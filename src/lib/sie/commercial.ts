// A1 Comercial y CRM + A6 crédito / cobranza (spec 13, 20, 27, 30).
import { CLIENTS, COMMERCIAL, PRODUCTS, type Sku } from "./master";
import type { Delivery, Invoice, Line, Order, PayMode, PlanDelivery, Quote, QuoteEval, SieState } from "./types";
import { DAY, HOUR, at, dayStart, fDate } from "./time";
import { log, nextId, notify, post } from "./core";
import { creditAvailable, effectiveMaxDiscount, priceLines, requiredAdvance, routeDiscount } from "./rules";
import { dayFor, supply, take, type Chunk } from "./planning";
import { findTrip, loadOf, MAX_LOAD, applyTrip } from "./logistics";
import { commitChunk, orchestrate } from "./engine";
import { round2 } from "./format";

export const clientOf = (id: string) => CLIENTS.find((c) => c.id === id);

export function exposure(s: SieState, clientId: string): number {
  const ar = s.invoices.filter((i) => i.clientId === clientId && i.kind === "venta").reduce((a, i) => a + i.balance, 0);
  let pending = 0;
  for (const o of s.orders.filter((x) => x.clientId === clientId && x.erp !== "cancelado" && x.financed > 0)) {
    const ds = s.deliveries.filter((d) => d.orderId === o.id && !d.invoiceId && d.state !== "no_realizada");
    const share = ds.reduce((a, d) => a + d.lines.reduce((b, l) => b + l.qty * (o.lines.find((x) => x.sku === l.sku)?.netPrice ?? 0), 0), 0) * 1.18;
    pending += o.total > 0 ? (share / o.total) * o.financed : 0;
  }
  return round2(ar + pending);
}
export function clientCredit(s: SieState, clientId: string) {
  const c = clientOf(clientId);
  const line = c?.credit ?? 0;
  const exp = exposure(s, clientId);
  return { line, exposure: exp, available: creditAvailable(line, exp), termDays: c?.termDays ?? 0 };
}
export function favorBalance(s: SieState, clientId: string): number {
  return round2(s.payments.filter((p) => p.clientId === clientId && p.status === "saldo_a_favor").reduce((a, p) => a + p.amount - p.applied, 0));
}

export function activeQuote(s: SieState, clientId: string): Quote | undefined {
  const chat = activeChat(s, clientId);
  return chat.quoteId ? s.quotes.find((q) => q.id === chat.quoteId) : undefined;
}
export function activeChat(s: SieState, clientId: string) {
  let c = s.chats.find((x) => x.clientId === clientId && !x.archived);
  if (!c) {
    c = { id: nextId(s, "CH"), clientId, messages: [], quoteId: null, archived: false, started: s.now };
    s.chats.push(c);
  }
  return c;
}
export function ensureQuote(s: SieState, clientId: string): Quote {
  const chat = activeChat(s, clientId);
  let q = chat.quoteId ? s.quotes.find((x) => x.id === chat.quoteId) : undefined;
  if (!q || q.status === "aceptada" || q.status === "vencida" || q.status === "cancelada") {
    const c = clientOf(clientId);
    q = { id: nextId(s, "COT"), clientId, version: 1, status: "negociacion", lines: [], discountRequested: 0, discountAgreed: 0, approvalId: null, deliveryMode: null, requestedDate: null, address: c?.address ?? "", contact: c ? `${c.contact} · ${c.phone}` : "", payment: null, createdAt: s.now, validUntil: s.now + COMMERCIAL.quoteDays * DAY, eval: null, orderId: null };
    s.quotes.push(q);
    chat.quoteId = q.id;
    log(s, "SOLICITUD_COMERCIAL_RECIBIDA", "A1", q.id, `Nueva cotización de ${c?.name ?? clientId}`);
  }
  return q;
}

/** Builds the delivery proposal for lines (no reservation). */
function planDeliveries(s: SieState, clientId: string, lines: Line[], mode: "unica" | "parcial" | null, requested: number | null): { deliveries: PlanDelivery[]; earliest: number | null; availability: string; chunks: Chunk[] } {
  const c = clientOf(clientId);
  const window = c?.window ?? [8, 12];
  const probeDay = dayStart(s.now) + 2 * DAY;
  let full = Math.max(dayStart(s.now), requested ?? 0);
  let firstDay: number | null = null;
  const used: Chunk[] = [];
  const perSku: { sku: Sku; qty: number; chunks: Chunk[] }[] = [];
  for (const l of lines) {
    const chunks = supply(s, l.sku, probeDay, { ctp: true });
    const t = take(s, chunks, l.qty, window);
    if (t.day === null) return { deliveries: [], earliest: null, availability: "Sin suministro factible en el horizonte de 21 días", chunks: [] };
    full = Math.max(full, t.day);
    used.push(...t.used);
    perSku.push({ sku: l.sku, qty: l.qty, chunks });
    const d0 = t.used[0] ? dayFor(s, t.used[0], window) : t.day;
    firstDay = firstDay === null ? d0 : Math.min(firstDay, d0);
  }
  const kinds = new Set(used.map((u) => u.kind));
  const availability = kinds.has("ctp") ? "Requiere capacidad adicional (nueva OP)" : kinds.has("op") || used.some((u) => u.label.startsWith("Lote en inspección")) ? "Stock + suministro futuro (lotes en inspección / OP programadas)" : "Cubierto con stock liberado";
  let groups: { date: number; lines: Line[] }[] = [{ date: full, lines }];
  if (mode === "parcial" && firstDay !== null && firstDay < full) {
    const early: Line[] = [], late: Line[] = [];
    for (const p of perSku) {
      const avail = p.chunks.filter((ch) => dayFor(s, ch, window) <= (firstDay ?? 0)).reduce((a, ch) => a + ch.qty, 0);
      const q1 = Math.min(p.qty, avail);
      if (q1 > 0) early.push({ sku: p.sku, qty: q1 });
      if (p.qty - q1 > 0) late.push({ sku: p.sku, qty: p.qty - q1 });
    }
    groups = early.length ? [{ date: Math.max(firstDay, requested ?? 0), lines: early }, ...(late.length ? [{ date: full, lines: late }] : [])] : groups;
  }
  // Split by conservation and by vehicle capacity.
  const deliveries: PlanDelivery[] = [];
  for (const g of groups) {
    for (const cold of [false, true]) {
      const ls = g.lines.filter((l) => PRODUCTS[l.sku].cold === cold);
      let cur: Line[] = [];
      const flush = () => { if (cur.length) deliveries.push({ date: g.date, window, lines: cur, source: availability }); cur = []; };
      for (const l of ls) {
        let left = l.qty;
        while (left > 0) {
          const room = maxFit(cur, l.sku);
          if (room <= 0) { flush(); continue; }
          const q = Math.min(room, left);
          const ex = cur.find((x) => x.sku === l.sku);
          if (ex) ex.qty += q; else cur.push({ sku: l.sku, qty: q });
          left -= q;
        }
      }
      flush();
    }
  }
  // Transport feasibility: first feasible day for each delivery.
  for (const d of deliveries) {
    for (let i = 0; i < 21; i++) {
      const probe = fakeDelivery(clientId, d);
      if (findTrip(s, probe, d.date)) break;
      d.date += DAY;
    }
  }
  return { deliveries, earliest: full, availability, chunks: used };
}
function maxFit(cur: Line[], sku: Sku): number {
  const l = loadOf(cur);
  const p = PRODUCTS[sku];
  let lo = 0, hi = 2000;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const t = loadOf([...cur.filter((x) => x.sku !== sku), { sku, qty: (cur.find((x) => x.sku === sku)?.qty ?? 0) + mid }]);
    if (t.kg <= MAX_LOAD.kg - 300 && t.pallets <= MAX_LOAD.pallets && t.m3 <= MAX_LOAD.m3) lo = mid; else hi = mid - 1;
  }
  void l; void p;
  return lo;
}
function fakeDelivery(clientId: string, d: PlanDelivery): Delivery {
  const ld = loadOf(d.lines);
  return { id: "PROBE", orderId: "", clientId, seq: 0, date: d.date, window: d.window, originalDate: d.date, lines: d.lines, prep: "pendiente", transport: "planificado", state: "pendiente", tripId: null, pickStart: null, pickEnd: null, packEnd: null, loadEnd: null, picks: [], delivered: [], pod: null, risk: null, proposal: null, kg: ld.kg, m3: ld.m3, pallets: ld.pallets, eta: null, arrivedAt: null, invoiceId: null, hold: null };
}

export function evaluateQuote(s: SieState, q: Quote): QuoteEval {
  const skus = q.lines.map((l) => l.sku);
  const pr = priceLines(q.lines, q.discountAgreed);
  const credit = clientCredit(s, q.clientId);
  const plan = q.lines.length ? planDeliveries(s, q.clientId, q.lines, q.deliveryMode, q.requestedDate) : { deliveries: [], earliest: null, availability: "", chunks: [] };
  const issues: string[] = [];
  const advancePaid = round2(s.payments.filter((p) => p.quoteId === q.id && (p.status === "verificado" || p.status === "aplicado")).reduce((a, p) => a + p.amount, 0));
  const pending = s.payments.some((p) => p.quoteId === q.id && p.status === "por_verificar");
  let req = 0, payOk = false, payNote = "";
  switch (q.payment) {
    case "anticipado": req = pr.total; payOk = advancePaid + 0.01 >= req; payNote = payOk ? "Pago anticipado verificado" : pending ? "Pago declarado: Finanzas está verificando la referencia" : `Debe abonarse S/ ${req.toFixed(2)} antes del registro`; break;
    case "credito": payOk = pr.total <= credit.available + 0.01; payNote = payOk ? `Dentro de la línea disponible (${credit.termDays} días)` : `Excede el crédito disponible (S/ ${credit.available.toFixed(2)}): elige abono inicial + crédito o contado`; break;
    case "abono_credito": req = requiredAdvance(pr.total, credit.available); payOk = credit.line > 0 && advancePaid + 0.01 >= req; payNote = credit.line <= 0 ? "El cliente no tiene línea de crédito" : payOk ? `Abono S/ ${req.toFixed(2)} verificado; saldo financiado S/ ${(pr.total - req).toFixed(2)}` : pending ? "Abono declarado: Finanzas está verificando" : `Abono inicial requerido S/ ${req.toFixed(2)}`; break;
    case "contra_entrega": payOk = pr.total <= COMMERCIAL.codMax; payNote = payOk ? "Pago completo al recibir la mercadería" : `Contra entrega solo hasta S/ ${COMMERCIAL.codMax.toLocaleString("es-PE")} por control de riesgo`; break;
    default: payNote = "Falta elegir la modalidad de pago";
  }
  if (!q.lines.length) issues.push("Agrega al menos un producto");
  const appr = q.approvalId ? s.approvals.find((a) => a.id === q.approvalId) : undefined;
  if (appr?.status === "pendiente") issues.push(`Descuento de ${(appr.requested * 100).toFixed(2)} % en evaluación por Jefatura Comercial`);
  if (q.lines.length && !plan.deliveries.length) issues.push(plan.availability || "Sin disponibilidad");
  if (!q.deliveryMode) issues.push("Falta elegir entrega única o entregas parciales");
  if (!payOk) issues.push(payNote);
  if (!q.address) issues.push("Falta la dirección de entrega");
  return {
    lines: pr.lines, subtotal: pr.subtotal, igv: pr.igv, total: pr.total, maxDiscount: effectiveMaxDiscount(skus, "jefatura"),
    marginOk: pr.lines.every((l) => l.margin + 1e-9 >= PRODUCTS[l.sku].minMargin),
    deliveries: plan.deliveries, earliestFull: plan.earliest, availability: plan.availability,
    creditAvailable: credit.available, requiredAdvance: req, advancePaid, payOk, payNote, issues, ready: issues.length === 0, computedAt: s.now,
  };
}
function touch(s: SieState, q: Quote, what: string): void {
  q.version += 1;
  q.eval = evaluateQuote(s, q);
  log(s, "COTIZACION_MODIFICADA", "A1", q.id, `${what} (versión ${q.version})`, { next: "Recalcular condiciones afectadas" });
}

// ---------------- Client operations (also used as LLM tools) ----------------
export type ClientOp =
  | { op: "set_line"; sku: Sku; qty: number }
  | { op: "remove_line"; sku: Sku }
  | { op: "discount"; pct: number }
  | { op: "delivery"; mode: "unica" | "parcial"; date?: string | null }
  | { op: "payment"; mode: PayMode }
  | { op: "address"; address: string; contact?: string }
  | { op: "declare_payment"; amount: number; method: string; reference: string }
  | { op: "accept"; version: number; key: string }
  | { op: "accept_date"; deliveryId: string }
  | { op: "reset_chat" }
  | { op: "read_notices" };

export function applyClientOp(s: SieState, clientId: string, o: ClientOp): string {
  if (o.op === "reset_chat") return resetChat(s, clientId);
  if (o.op === "read_notices") { for (const n of s.notices) if (n.clientId === clientId) n.read = true; return "ok"; }
  if (o.op === "accept_date") return acceptDate(s, clientId, o.deliveryId);
  const q = ensureQuote(s, clientId);
  if (o.op !== "accept" && q.status === "pendiente" && o.op !== "declare_payment" && o.op !== "discount") q.status = "negociacion";
  switch (o.op) {
    case "set_line": {
      const qty = Math.max(0, Math.round(o.qty));
      if (!PRODUCTS[o.sku]) return "Producto no existe";
      const ex = q.lines.find((l) => l.sku === o.sku);
      if (qty === 0) q.lines = q.lines.filter((l) => l.sku !== o.sku);
      else if (ex) ex.qty = qty; else q.lines.push({ sku: o.sku, qty });
      touch(s, q, `Carrito: ${PRODUCTS[o.sku].short} = ${qty} cajas`);
      return `Carrito actualizado: ${PRODUCTS[o.sku].name} ${qty} cajas. Los demás productos se conservan.`;
    }
    case "remove_line": q.lines = q.lines.filter((l) => l.sku !== o.sku); touch(s, q, `Retirado ${o.sku}`); return "Producto retirado del carrito.";
    case "discount": {
      const d = Math.round(o.pct * 100) / 10000;
      const r = routeDiscount(q.lines.map((l) => l.sku), d);
      q.discountRequested = d;
      if (r.route === "auto") { q.discountAgreed = d; touch(s, q, `Descuento ${(d * 100).toFixed(2)} % aplicado`); s.stats.autoActs += 1; return `Descuento de ${(d * 100).toFixed(2)} % aplicado (${r.reason})`; }
      if (r.route === "rechazo") { touch(s, q, "Descuento rechazado"); return `No es posible: ${r.reason} Máximo posible ${(effectiveMaxDiscount(q.lines.map((l) => l.sku), "jefatura") * 100).toFixed(2)} %.`; }
      for (const a of s.approvals) if (a.quoteId === q.id && a.status === "pendiente") a.status = "cancelada";
      const ap = { id: nextId(s, "DSC"), quoteId: q.id, clientId, requested: d, status: "pendiente" as const, resolved: null, created: s.now, decidedAt: null, quoteVersion: q.version + 1 };
      s.approvals.push(ap); q.approvalId = ap.id; q.status = "pendiente";
      touch(s, q, `Descuento ${(d * 100).toFixed(2)} % enviado a Jefatura`);
      return `Solicitud de ${(d * 100).toFixed(2)} % enviada a Jefatura Comercial. Mientras tanto se mantiene ${(q.discountAgreed * 100).toFixed(2)} %.`;
    }
    case "delivery": {
      q.deliveryMode = o.mode;
      if (o.date) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(o.date); q.requestedDate = m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) + 5 * HOUR : null; }
      touch(s, q, `Entrega ${o.mode}`);
      const ev = q.eval;
      return ev && ev.deliveries.length ? `Entrega ${o.mode === "unica" ? "única" : "parcial"}: ${ev.deliveries.map((d) => `${fDate(d.date)} ${d.window[0]}:00–${d.window[1]}:00 (${d.lines.map((l) => `${l.qty} ${PRODUCTS[l.sku].short}`).join(", ")})`).join(" · ")}` : "Entrega registrada.";
    }
    case "payment": q.payment = o.mode; touch(s, q, `Pago ${o.mode}`); return q.eval?.payNote ?? "";
    case "address": q.address = o.address.slice(0, 200); if (o.contact) q.contact = o.contact.slice(0, 120); touch(s, q, "Dirección de entrega"); return "Dirección de entrega actualizada (la dirección maestra no cambia).";
    case "declare_payment": return declarePayment(s, clientId, q.id, o.amount, o.method, o.reference);
    case "accept": return confirmQuote(s, q, o.version, o.key);
    default: return "";
  }
}

function declarePayment(s: SieState, clientId: string, quoteId: string, amount: number, method: string, reference: string): string {
  const ref = reference.trim().toUpperCase();
  if (!ref || amount <= 0) return "Indica importe y referencia de la operación.";
  if (s.payments.some((p) => p.reference === ref && p.status !== "rechazado")) { log(s, "PAGO_DUPLICADO", "A6", ref, "Referencia ya registrada: segunda aplicación rechazada"); return "Esa referencia ya fue registrada; no se aplica dos veces."; }
  s.payments.push({ id: nextId(s, "PG"), clientId, orderId: null, quoteId, invoiceId: null, amount: round2(amount), method, reference: ref, at: s.now, status: "por_verificar", applied: 0, note: "Declarado por el cliente" });
  log(s, "PAGO_REGISTRADO", "Cliente", ref, `Abono declarado S/ ${amount.toFixed(2)} (${method}); pendiente de verificación`, { rule: "Un abono no verificado no se considera pagado" });
  const q = s.quotes.find((x) => x.id === quoteId);
  if (q) q.eval = evaluateQuote(s, q);
  return `Registramos tu abono de S/ ${amount.toFixed(2)} (ref. ${ref}). Finanzas lo verificará antes de usarlo.`;
}

function resetChat(s: SieState, clientId: string): string {
  const chat = activeChat(s, clientId);
  const q = chat.quoteId ? s.quotes.find((x) => x.id === chat.quoteId) : undefined;
  if (q && (q.status === "negociacion" || q.status === "pendiente")) {
    q.status = "cancelada";
    for (const a of s.approvals) if (a.quoteId === q.id && a.status === "pendiente") a.status = "cancelada";
    for (const p of s.payments) if (p.quoteId === q.id && (p.status === "verificado" || p.status === "por_verificar")) { p.status = p.status === "verificado" ? "saldo_a_favor" : p.status; p.note = "Negociación descartada: saldo a favor pendiente de aplicación"; }
  }
  chat.archived = true;
  activeChat(s, clientId);
  log(s, "CHAT_REINICIADO", "A1", clientId, "Conversación archivada; pedidos confirmados continúan");
  return "ok";
}

/** Client acceptance → revalidation and atomic ERP registration (spec 13.7, 27 etapa 16, 37). */
export function confirmQuote(s: SieState, q: Quote, version: number, key: string): string {
  const dup = s.orders.find((o) => o.idempotencyKey === key);
  if (dup) return `El pedido ${dup.id} ya estaba registrado.`;
  if (version !== q.version) return "Las condiciones cambiaron desde que las viste. Revisa la ficha actualizada y acepta nuevamente.";
  if (q.status === "aceptada") return "Esta cotización ya fue aceptada.";
  if (q.validUntil < s.now) return "La cotización venció. Actualízala para continuar.";
  const shown = q.eval;
  const fresh = evaluateQuote(s, q);
  const same = shown && fresh.total === shown.total && JSON.stringify(fresh.deliveries.map((d) => [d.date, d.lines])) === JSON.stringify(shown.deliveries.map((d) => [d.date, d.lines]));
  if (!fresh.ready) { q.eval = fresh; return `Aún no se puede registrar: ${fresh.issues.join("; ")}.`; }
  if (!same) { q.version += 1; q.eval = fresh; log(s, "REVALIDACION_CAMBIO", "A0", q.id, "Las condiciones visibles cambiaron: se solicita nueva aceptación"); return "Al revalidar cambió la disponibilidad. Te muestro las nuevas condiciones para que las aceptes."; }
  const draft = structuredClone(s);
  const ok = registerOrder(draft, draft.quotes.find((x) => x.id === q.id) as Quote, fresh, key);
  if (typeof ok === "string") return ok;
  Object.assign(s, draft);
  return `Pedido ${ok.id} registrado en ERP. Total S/ ${ok.total.toFixed(2)}.`;
}
function registerOrder(s: SieState, q: Quote, ev: QuoteEval, key: string): Order | string {
  const c = clientOf(q.clientId);
  const credit = clientCredit(s, q.clientId);
  const payment = q.payment as PayMode;
  const advance = payment === "anticipado" ? ev.total : payment === "abono_credito" ? ev.requiredAdvance : 0;
  const financed = payment === "credito" ? ev.total : payment === "abono_credito" ? round2(ev.total - advance) : 0;
  if (financed > credit.available + 0.01) return "El crédito disponible cambió; elige otra modalidad de pago.";
  const order: Order = {
    id: nextId(s, "PED"), clientId: q.clientId, quoteId: q.id, quoteVersion: q.version, created: s.now, lines: ev.lines, subtotal: ev.subtotal, igv: ev.igv, total: ev.total,
    payment, termDays: c?.termDays ?? 0, advance, financed, address: q.address, contact: q.contact, deliveryIds: [], erp: "confirmado", availability: "stock", idempotencyKey: key,
  };
  s.orders.push(order);
  let seq = 0;
  let kinds = new Set<string>();
  for (const pd of ev.deliveries) {
    seq += 1;
    const ld = loadOf(pd.lines);
    const d: Delivery = { id: `${order.id}-E${seq}`, orderId: order.id, clientId: q.clientId, seq, date: pd.date, window: pd.window, originalDate: pd.date, lines: pd.lines.map((l) => ({ ...l })), prep: "pendiente", transport: "planificado", state: "pendiente", tripId: null, pickStart: at(pd.date, 4), pickEnd: null, packEnd: null, loadEnd: null, picks: [], delivered: [], pod: null, risk: null, proposal: null, kg: ld.kg, m3: ld.m3, pallets: ld.pallets, eta: null, arrivedAt: null, invoiceId: null, hold: null };
    s.deliveries.push(d); order.deliveryIds.push(d.id);
    for (const l of d.lines) {
      const chunks = supply(s, l.sku, d.date, { ctp: true }).filter((ch) => dayFor(s, ch, d.window) <= d.date);
      const t = take(s, chunks, l.qty, d.window);
      if (t.day === null || t.day > d.date) return "Al registrar, el suministro ya no alcanza. Actualiza la cotización.";
      for (const ch of t.used) { commitChunk(s, d, ch); kinds.add(ch.kind); }
    }
    const plan = findTrip(s, d, d.date);
    if (!plan) return "Al registrar, no hay vehículo factible para la fecha. Actualiza la cotización.";
    applyTrip(s, d, plan);
  }
  order.availability = kinds.has("ctp") ? "capacidad_adicional" : kinds.has("op") ? "suministro_futuro" : "stock";
  // Apply verified advances to the order.
  let left = advance;
  for (const p of s.payments.filter((x) => x.quoteId === q.id && x.status === "verificado")) {
    p.orderId = order.id; p.status = "aplicado"; p.applied = p.amount; left -= p.amount;
  }
  if (advance > 0) {
    s.invoices.push({ id: nextId(s, "F-ANT"), clientId: q.clientId, orderId: order.id, deliveryId: null, kind: "anticipo", issued: s.now, net: round2(advance / 1.18), igv: round2(advance - advance / 1.18), total: advance, advanceApplied: 0, balance: 0, due: s.now, status: "pagada" });
  }
  q.status = "aceptada"; q.orderId = order.id;
  s.stats.autoActs += 1;
  log(s, "ACEPTACION_CLIENTE_RECIBIDA", "Cliente", q.id, `Versión ${q.version} aceptada`);
  log(s, "PEDIDO_CONFIRMADO", "ERP", order.id, `${c?.name}: S/ ${order.total.toFixed(2)} · ${order.deliveryIds.length} entrega(s) · ${payment}`, { rule: "Revalidación automática sin segunda confirmación comercial", decision: "Reservas, suministro futuro, transporte y exposición registrados en una sola transacción", next: "Ejecución automática" });
  notify(s, q.clientId, `Pedido ${order.id} confirmado. Entregas: ${ev.deliveries.map((d) => fDate(d.date)).join(", ")}.`);
  void left;
  orchestrate(s);
  return order;
}

function acceptDate(s: SieState, clientId: string, deliveryId: string): string {
  const d = s.deliveries.find((x) => x.id === deliveryId && x.clientId === clientId);
  if (!d || !d.proposal) return "No hay una propuesta pendiente para esa entrega.";
  if (d.transport === "con_incidencia" || d.transport === "en_transito" || d.transport === "en_destino") {
    d.proposal = null; d.risk = null;
    log(s, "NUEVA_FECHA_ACEPTADA", "Cliente", d.id, "Cliente acepta la nueva hora de llegada");
    return "Aceptaste la nueva hora de llegada.";
  }
  const newDate = d.proposal.date;
  // Release current commitments and recommit for the new date.
  for (const l of s.lots) l.commits = l.commits.filter((c) => c.deliveryId !== d.id);
  for (const o of s.ops) o.commits = o.commits.filter((c) => c.deliveryId !== d.id);
  const trip = d.tripId ? s.trips.find((t) => t.id === d.tripId) : undefined;
  if (trip) trip.stops = trip.stops.filter((st) => st.deliveryId !== d.id);
  d.tripId = null; d.date = newDate; d.pickStart = at(newDate, 4);
  for (const l of d.lines) {
    const t = take(s, supply(s, l.sku, newDate, { ctp: true }).filter((ch) => dayFor(s, ch, d.window) <= newDate), l.qty, d.window);
    for (const ch of t.used) commitChunk(s, d, ch);
  }
  d.proposal = null; d.risk = null;
  log(s, "NUEVA_FECHA_ACEPTADA", "Cliente", d.id, `Nuevo compromiso ${fDate(newDate)} (fecha original conservada para OTIF)`, { next: "Actualizar compromiso y recursos" });
  orchestrate(s);
  return `Nueva fecha aceptada: ${fDate(newDate)}.`;
}

// ---------------- POD, invoicing and payments ----------------
export function registerPod(s: SieState, deliveryId: string, receiver: string, lines: Line[], notes: string, pay?: { method: string; amount: number; reference: string }): string {
  const d = s.deliveries.find((x) => x.id === deliveryId);
  if (!d) return "Entrega no encontrada";
  if (d.hold) return "La carga está bloqueada por Calidad (desviación térmica). Registra primero la evaluación.";
  if (!(d.transport === "en_destino" || d.transport === "con_incidencia") || d.arrivedAt === null) return "El vehículo aún no llega al destino: no se puede acreditar la entrega.";
  const order = s.orders.find((o) => o.id === d.orderId);
  if (!order) return "Pedido no encontrado";
  const delivered = d.lines.map((l) => ({ sku: l.sku, qty: Math.max(0, Math.min(l.qty, Math.round(lines.find((x) => x.sku === l.sku)?.qty ?? l.qty))) }));
  const missing = d.lines.map((l) => ({ sku: l.sku, qty: l.qty - (delivered.find((x) => x.sku === l.sku)?.qty ?? 0) })).filter((l) => l.qty > 0);
  d.delivered = delivered; d.pod = { receiver, at: s.now, lines: delivered, notes, signed: true, ...(pay ? { payMethod: pay.method, payAmount: pay.amount, payRef: pay.reference } : {}) };
  d.transport = "entregado"; d.state = missing.length ? "parcial" : "completa";
  // Cost of goods sold and returned goods.
  let cogs = 0;
  for (const l of delivered) cogs += l.qty * PRODUCTS[l.sku].stdCost;
  const back = missing.reduce((a, l) => a + l.qty * PRODUCTS[l.sku].stdCost, 0);
  post(s, `Costo de venta ${d.id}`, [{ account: "Costo de ventas", debit: cogs }, ...(back > 0 ? [{ account: "Inventario productos terminados", debit: back }] : []), { account: "Mercadería en tránsito", credit: cogs + back }]);
  for (const m of missing) {
    const pick = d.picks.find((p) => p.sku === m.sku);
    const lot = pick ? s.lots.find((x) => x.id === pick.lotId) : undefined;
    if (lot) { lot.qty += m.qty; lot.zone = PRODUCTS[m.sku].cold ? "Z-FRI" : "Z-SEC"; }
  }
  // Invoice (SUNAT simulated): issue at delivery; apply advances first.
  const net = round2(delivered.reduce((a, l) => a + l.qty * (order.lines.find((x) => x.sku === l.sku)?.netPrice ?? 0), 0));
  const igv = round2(net * 0.18), total = round2(net + igv);
  const usedAdv = s.invoices.filter((i) => i.orderId === order.id && i.kind === "venta").reduce((a, i) => a + i.advanceApplied, 0);
  const advLeft = round2(Math.max(0, order.advance - usedAdv));
  const advanceApplied = Math.min(advLeft, total);
  const inv: Invoice = { id: nextId(s, "F001"), clientId: d.clientId, orderId: order.id, deliveryId: d.id, kind: "venta", issued: s.now, net, igv, total, advanceApplied, balance: round2(total - advanceApplied), due: order.payment === "contra_entrega" ? s.now : s.now + order.termDays * DAY, status: "pendiente" };
  if (inv.balance <= 0.004) inv.status = "pagada";
  s.invoices.push(inv); d.invoiceId = inv.id;
  post(s, `Factura simulada ${inv.id}`, [{ account: "Cuentas por cobrar", debit: inv.balance }, ...(advanceApplied > 0 ? [{ account: "Anticipos de clientes", debit: advanceApplied }] : []), { account: "Ventas", credit: net }, { account: "IGV por pagar", credit: igv }]);
  log(s, "ENTREGA_ACREDITADA", "A5", d.id, `Constancia firmada por ${receiver}; ${d.state === "completa" ? "entrega completa" : "entrega parcial"}`, { decision: `Factura simulada ${inv.id} por S/ ${total.toFixed(2)}; ingreso reconocido por transferencia de control (NIIF 15)` });
  notify(s, d.clientId, `Entrega ${d.id} acreditada (${d.state}). Factura simulada ${inv.id}: saldo S/ ${inv.balance.toFixed(2)}${inv.balance > 0 ? `, vence ${fDate(inv.due)}` : ""}.`);
  if (pay && pay.amount > 0) registerPaymentInternal(s, d.clientId, pay.amount, pay.method, pay.reference, inv.id);
  if (missing.length) {
    const ld = loadOf(missing);
    const nd: Delivery = { ...d, id: `${d.id}-S`, seq: d.seq + 10, lines: missing, date: dayStart(s.now) + DAY, originalDate: d.originalDate, prep: "pendiente", transport: "planificado", state: "pendiente", tripId: null, pickStart: at(dayStart(s.now) + DAY, 4), pickEnd: null, packEnd: null, loadEnd: null, picks: [], delivered: [], pod: null, risk: null, proposal: null, kg: ld.kg, m3: ld.m3, pallets: ld.pallets, eta: null, arrivedAt: null, invoiceId: null, hold: null };
    s.deliveries.push(nd); order.deliveryIds.push(nd.id);
    for (const m of missing) {
      const pick = d.picks.find((p) => p.sku === m.sku);
      const lot = pick ? s.lots.find((x) => x.id === pick.lotId) : undefined;
      if (lot) lot.commits.push({ orderId: order.id, deliveryId: nd.id, qty: m.qty });
    }
    log(s, "SALDO_LOGISTICO_PENDIENTE", "A0", nd.id, `Saldo de ${missing.map((m) => `${m.qty} ${PRODUCTS[m.sku].short}`).join(", ")} reprogramado`);
  }
  const all = s.deliveries.filter((x) => x.orderId === order.id);
  order.erp = all.every((x) => x.transport === "entregado") ? "completado" : "en_ejecucion";
  s.stats.humanActs += 1;
  orchestrate(s);
  return `Entrega ${d.id} acreditada.`;
}

export function registerPaymentInternal(s: SieState, clientId: string, amount: number, method: string, reference: string, invoiceId?: string): string {
  const ref = reference.trim().toUpperCase();
  if (!ref || amount <= 0) return "Importe y referencia son obligatorios.";
  if (s.payments.some((p) => p.reference === ref && p.status !== "rechazado")) { log(s, "PAGO_DUPLICADO", "A6", ref, "Referencia ya registrada: se rechaza la segunda aplicación"); return "Pago duplicado: la referencia ya existe."; }
  const p = { id: nextId(s, "PG"), clientId, orderId: null as string | null, quoteId: null, invoiceId: invoiceId ?? null, amount: round2(amount), method, reference: ref, at: s.now, status: "aplicado" as Invoice["status"] | "aplicado" | "saldo_a_favor", applied: 0, note: "Registrado por Finanzas" };
  let left = p.amount;
  const targets = s.invoices.filter((i) => i.clientId === clientId && i.kind === "venta" && i.balance > 0.004 && (!invoiceId || i.id === invoiceId)).sort((a, b) => a.due - b.due);
  for (const inv of targets) {
    if (left <= 0) break;
    const q = Math.min(left, inv.balance);
    inv.balance = round2(inv.balance - q); left = round2(left - q);
    inv.status = inv.balance <= 0.004 ? "pagada" : "parcial";
    p.orderId = inv.orderId;
  }
  p.applied = round2(p.amount - left);
  if (left > 0) { p.status = "saldo_a_favor"; p.note = "Excedente como saldo a favor"; }
  s.payments.push({ ...p, status: p.status as "aplicado" | "saldo_a_favor" });
  post(s, `Cobranza ${ref}`, [{ account: "Caja y bancos", debit: p.amount }, { account: "Cuentas por cobrar", credit: p.applied }, ...(left > 0 ? [{ account: "Anticipos de clientes", credit: left }] : [])]);
  log(s, "PAGO_CONCILIADO", "A6", ref, `S/ ${p.amount.toFixed(2)} aplicado a ${targets.length ? targets.map((t) => t.id).join(", ") : "saldo a favor"}`, { decision: "Saldo y crédito disponible actualizados" });
  notify(s, clientId, `Registramos tu pago de S/ ${p.amount.toFixed(2)} (ref. ${ref}).`);
  return "Pago aplicado.";
}
export function verifyPayment(s: SieState, paymentId: string, ok: boolean): string {
  const p = s.payments.find((x) => x.id === paymentId);
  if (!p || p.status !== "por_verificar") return "Pago no pendiente";
  p.status = ok ? "verificado" : "rechazado";
  s.stats.humanActs += 1;
  log(s, ok ? "ABONO_CONFIRMADO" : "PAGO_RECHAZADO", "A6", p.id, `${p.reference}: S/ ${p.amount.toFixed(2)} ${ok ? "verificado" : "no identificado"}`, { decision: ok ? "Actualizar negociación, exposición y saldo" : "No se reduce la deuda" });
  post(s, ok ? `Anticipo ${p.reference}` : "—", ok ? [{ account: "Caja y bancos", debit: p.amount }, { account: "Anticipos de clientes", credit: p.amount }] : []);
  notify(s, p.clientId, ok ? `Tu abono ref. ${p.reference} fue verificado. Ya puedes aceptar las condiciones.` : `No pudimos identificar el abono ref. ${p.reference}. Verifica la operación.`);
  const q = p.quoteId ? s.quotes.find((x) => x.id === p.quoteId) : undefined;
  if (q && (q.status === "negociacion" || q.status === "pendiente")) { q.version += 1; q.eval = evaluateQuote(s, q); }
  return "ok";
}
export function decideDiscount(s: SieState, approvalId: string, decision: "aprobar" | "rechazar" | "contraoferta", pct?: number): string {
  const a = s.approvals.find((x) => x.id === approvalId);
  if (!a || a.status !== "pendiente") return "Solicitud no pendiente";
  const q = s.quotes.find((x) => x.id === a.quoteId);
  if (!q) return "Cotización no encontrada";
  const skus = q.lines.map((l) => l.sku);
  if (decision === "contraoferta") {
    const d = Math.round((pct ?? 0) * 100) / 10000;
    const r = routeDiscount(skus, d);
    if (r.route === "rechazo") return r.reason;
    a.status = "contraoferta"; a.resolved = d; q.discountAgreed = d;
  } else if (decision === "aprobar") {
    if (!routeDiscount(skus, a.requested).route.match(/auto|jefatura/)) return "El descuento ya no cumple el margen";
    a.status = "aprobada"; a.resolved = a.requested; q.discountAgreed = a.requested;
  } else { a.status = "rechazada"; a.resolved = q.discountAgreed; }
  a.decidedAt = s.now; q.status = "negociacion"; q.approvalId = null;
  s.stats.humanActs += 1;
  q.version += 1; q.eval = evaluateQuote(s, q);
  log(s, "DESCUENTO_RESUELTO", "A1", a.id, `Jefatura: ${decision} → ${((a.resolved ?? 0) * 100).toFixed(2)} %`, { next: "Actualizar versión de cotización" });
  const chat = s.chats.find((c) => c.clientId === a.clientId && !c.archived && c.quoteId === q.id);
  const msg = decision === "rechazar" ? `Jefatura Comercial no aprobó el ${(a.requested * 100).toFixed(2)} %. Se mantiene ${(q.discountAgreed * 100).toFixed(2)} %.` : `Jefatura Comercial ${decision === "aprobar" ? "aprobó" : "propone"} un descuento de ${((a.resolved ?? 0) * 100).toFixed(2)} %. La ficha de cotización está actualizada.`;
  chat?.messages.push({ role: "assistant", text: msg, at: s.now, card: "quote" });
  notify(s, a.clientId, msg);
  return "ok";
}
