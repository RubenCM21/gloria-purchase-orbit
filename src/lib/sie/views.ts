// Read models: client-safe portal view, pending human decisions and BI (spec 22, 35.2, 51).
import { CLIENTS, PRODUCTS, SKUS, NODES } from "./master";
import type { Decision, Delivery, SieState } from "./types";
import { DAY, HOUR, at, fDate, fTime } from "./time";
import { clientCredit, favorBalance } from "./commercial";
import { opProgress } from "./engine";
import { lotFree, wape } from "./planning";
import { tripPosition } from "./logistics";

export function deliveryStatus(d: Delivery, now: number): { label: string; progress: number } {
  if (d.transport === "entregado") return { label: d.state === "parcial" ? "Entregado parcialmente" : "Entregado", progress: 100 };
  if (d.hold) return { label: "En evaluación de Calidad", progress: 70 };
  if (d.proposal) return { label: "Entrega reprogramada: propuesta pendiente", progress: 10 };
  if (d.transport === "en_destino") return { label: "En destino: registrando constancia", progress: 95 };
  if (d.transport === "en_transito" || d.transport === "con_incidencia") {
    const eta = d.eta ?? now;
    const near = eta - now < 30 * 60000;
    return { label: d.transport === "con_incidencia" ? "En tránsito con incidencia" : near ? "Próximo a llegar" : "En tránsito", progress: 80 };
  }
  if (d.prep === "cargado") return { label: "Listo para despacho", progress: 60 };
  if (d.prep === "picking") {
    const end = d.loadEnd ?? now, start = d.pickStart ?? now;
    const f = end > start ? Math.min(1, Math.max(0, (now - start) / (end - start))) : 0;
    return { label: (d.packEnd && now > (d.pickEnd ?? 0)) ? "En embalaje" : "En preparación", progress: Math.round(30 + 30 * f) };
  }
  if (d.risk) return { label: "Pendiente de disponibilidad", progress: 15 };
  return { label: "Entrega programada", progress: 20 };
}

export function clientView(s: SieState, clientId: string) {
  const c = CLIENTS.find((x) => x.id === clientId);
  if (!c) throw new Error("Cliente no registrado");
  const chat = s.chats.find((x) => x.clientId === clientId && !x.archived);
  const quote = chat?.quoteId ? s.quotes.find((q) => q.id === chat.quoteId) ?? null : null;
  const orders = s.orders.filter((o) => o.clientId === clientId).sort((a, b) => b.created - a.created).map((o) => ({
    id: o.id, created: o.created, lines: o.lines, total: o.total, payment: o.payment, erp: o.erp, advance: o.advance, financed: o.financed,
    deliveries: s.deliveries.filter((d) => d.orderId === o.id).map((d) => {
      const trip = d.tripId ? s.trips.find((t) => t.id === d.tripId) : undefined;
      const st = deliveryStatus(d, s.now);
      // Only this client's own stop: no other addresses, loads or recipients of a shared truck.
      return { id: d.id, date: d.date, originalDate: d.originalDate, window: d.window, lines: d.lines, delivered: d.delivered, status: st.label, progress: st.progress, eta: d.eta, vehicle: trip?.vehicleId ?? null, pod: d.pod ? { receiver: d.pod.receiver, at: d.pod.at } : null, proposal: d.proposal, invoiceId: d.invoiceId };
    }),
    invoices: s.invoices.filter((i) => i.orderId === o.id),
  }));
  const invoices = s.invoices.filter((i) => i.clientId === clientId);
  return {
    now: s.now, clock: s.clock, aiDown: s.aiDown,
    client: { id: c.id, name: c.name, legal: c.legal, address: c.address, contact: c.contact, phone: c.phone, window: c.window, district: c.district },
    credit: { ...clientCredit(s, clientId), favor: favorBalance(s, clientId) },
    catalog: SKUS.map((sku) => ({ sku, name: PRODUCTS[sku].name, unit: PRODUCTS[sku].unit, pack: PRODUCTS[sku].pack, listPrice: PRODUCTS[sku].listPrice, image: PRODUCTS[sku].image, cold: PRODUCTS[sku].cold })),
    chat: chat?.messages ?? [],
    quote: quote ? { id: quote.id, version: quote.version, status: quote.status, lines: quote.lines, discountRequested: quote.discountRequested, discountAgreed: quote.discountAgreed, deliveryMode: quote.deliveryMode, requestedDate: quote.requestedDate, address: quote.address, contact: quote.contact, payment: quote.payment, validUntil: quote.validUntil, eval: quote.eval, approvalPending: !!(quote.approvalId && s.approvals.find((a) => a.id === quote.approvalId)?.status === "pendiente") } : null,
    orders, invoices,
    payments: s.payments.filter((p) => p.clientId === clientId).map((p) => ({ id: p.id, amount: p.amount, method: p.method, reference: p.reference, at: p.at, status: p.status, applied: p.applied })),
    notices: s.notices.filter((n) => n.clientId === clientId).slice(0, 40),
  };
}
export type ClientView = ReturnType<typeof clientView>;

export function decisions(s: SieState): Decision[] {
  const out: Decision[] = [];
  for (const a of s.approvals.filter((x) => x.status === "pendiente")) out.push({ id: a.id, kind: "descuento", title: `Descuento ${(a.requested * 100).toFixed(2)} %`, detail: `${CLIENTS.find((c) => c.id === a.clientId)?.name} · ${a.quoteId}`, owner: "Jefatura Comercial", ref: "/interno/comercial", created: a.created });
  for (const l of s.lots.filter((x) => x.quality === "lista_decision")) out.push({ id: l.id, kind: "calidad", title: `Liberar lote ${l.id}`, detail: `${PRODUCTS[l.sku].short} · ${l.qty} cajas`, owner: "Calidad", ref: "/interno/calidad", created: l.releaseDue });
  for (const w of s.workOrders.filter((x) => x.status === "esperando_acreditacion")) out.push({ id: w.id, kind: "mantenimiento", title: `Acreditar reparación ${w.machineId}`, detail: w.note, owner: "Mantenimiento", ref: "/interno/activos", created: w.estEnd });
  for (const w of s.workOrders.filter((x) => x.status === "esperando_sanitaria")) out.push({ id: w.id, kind: "sanitaria", title: `Liberación sanitaria ${w.machineId}`, detail: `${w.sanitaryMin} min de control`, owner: "Calidad", ref: "/interno/calidad", created: w.estEnd });
  for (const p of s.purchases.filter((x) => x.status === "esperando_decision")) out.push({ id: p.id, kind: "compra", title: `Autorizar ${p.id}`, detail: `S/ ${p.total.toFixed(2)} · ${p.reason}`, owner: "Responsable presupuestal", ref: "/interno/abastecimiento", created: p.created });
  for (const a of s.pendingAdjust) out.push({ id: a.id, kind: "ajuste", title: `Ajuste de inventario ${a.lotId}`, detail: `${a.diff} cajas · S/ ${a.cost.toFixed(2)}`, owner: "Responsable autorizado", ref: "/interno/almacenes", created: a.created });
  for (const p of s.payments.filter((x) => x.status === "por_verificar")) out.push({ id: p.id, kind: "pago", title: `Verificar abono ${p.reference}`, detail: `S/ ${p.amount.toFixed(2)} · ${CLIENTS.find((c) => c.id === p.clientId)?.name}`, owner: "Finanzas", ref: "/interno/finanzas", created: p.at });
  for (const d of s.deliveries.filter((x) => x.transport === "en_destino" && !x.pod)) out.push({ id: d.id, kind: "pod", title: `Registrar constancia ${d.id}`, detail: `${CLIENTS.find((c) => c.id === d.clientId)?.name} · llegada ${fTime(d.arrivedAt)}`, owner: "Transporte (receptor)", ref: "/interno/transporte", created: d.arrivedAt ?? s.now });
  for (const d of s.deliveries.filter((x) => x.hold)) out.push({ id: d.id, kind: "termica", title: `Evaluación térmica ${d.id}`, detail: d.hold ?? "", owner: "Calidad", ref: "/interno/calidad", created: s.now });
  for (const d of s.deliveries.filter((x) => x.proposal)) out.push({ id: d.id, kind: "cliente", title: `Cliente debe aceptar nueva fecha ${d.id}`, detail: d.proposal?.reason ?? "", owner: "Cliente", ref: "/interno/comercial", created: s.now });
  return out;
}

export function positions(s: SieState) {
  return s.trips.filter((t) => t.status === "en_ruta" || (t.status === "planificado" && t.date === s.now - ((s.now - 5 * HOUR) % DAY))).map((t) => ({ id: t.id, vehicleId: t.vehicleId, ...tripPosition(t, s.now), status: t.status }));
}

export function kpis(s: SieState) {
  const done = s.deliveries.filter((d) => d.transport === "entregado" && d.pod);
  const otifOriginal = done.length ? (done.filter((d) => d.state === "completa" && (d.pod?.at ?? 0) <= at(d.originalDate, d.window[1])).length / done.length) * 100 : null;
  const otifLast = done.length ? (done.filter((d) => d.state === "completa" && (d.pod?.at ?? 0) <= Math.max(at(d.date, d.window[1]), d.eta ?? 0) + 30 * 60000).length / done.length) * 100 : null;
  const quotes = s.quotes.filter((q) => q.lines.length);
  const conv = quotes.length ? (quotes.filter((q) => q.status === "aceptada").length / quotes.length) * 100 : null;
  const sales = s.orders.reduce((a, o) => a + o.subtotal, 0);
  const avgDisc = s.orders.length ? (s.orders.reduce((a, o) => a + (o.lines[0]?.discount ?? 0), 0) / s.orders.length) * 100 : null;
  const failures = s.machines.reduce((a, m) => a + m.failures, 0);
  const repairH = s.machines.reduce((a, m) => a + m.repairHours, 0);
  const hours = s.machines.reduce((a, m) => a + m.hours, 0);
  const finished = s.ops.filter((o) => o.status === "terminada");
  const yieldPct = finished.length ? (finished.reduce((a, o) => a + o.expectedGood, 0) / finished.reduce((a, o) => a + o.qty, 0)) * 100 : null;
  const up = s.machines.filter((m) => m.status === "operativa").length / s.machines.length;
  const released = s.lots.filter((l) => l.quality === "liberado" && l.origin.startsWith("OP")).length;
  const rejected = s.lots.filter((l) => l.quality === "rechazado").length;
  const pos = s.purchases.filter((p) => p.status === "conforme");
  const vehUtil = s.trips.filter((t) => t.status !== "cancelado").map((t) => t.kg / 8000);
  const ar = s.invoices.reduce((a, i) => a + i.balance, 0);
  const overdue = s.invoices.filter((i) => i.status === "vencida").reduce((a, i) => a + i.balance, 0);
  const b = s.balances;
  const revenue = -(b["Ventas"] ?? 0);
  const cogs = b["Costo de ventas"] ?? 0;
  const expenses = ["Gastos de distribución", "Gastos de mantenimiento", "Gastos operativos", "Costo de no calidad", "Pérdidas por vencimiento", "Pérdidas de inventario"].reduce((a, k) => a + (b[k] ?? 0), 0);
  const elig = s.stats.autoActs + s.stats.humanActs;
  const resolved = s.incidents.filter((i) => i.respondedAt && i.activatedAt);
  return {
    comercial: { sales, quotes: quotes.length, conversion: conv, avgDiscount: avgDisc, orders: s.orders.length },
    planeamiento: { wape: SKUS.map((k) => ({ sku: k, wape: wape(s, k) })), freeFuture: SKUS.map((k) => ({ sku: k, qty: s.ops.filter((o) => o.sku === k && o.status !== "terminada" && o.status !== "cancelada").reduce((a, o) => a + Math.max(0, o.expectedGood - o.commits.reduce((x, c) => x + c.qty, 0)), 0) })) },
    produccion: { yieldPct, oee: yieldPct === null ? null : up * 0.95 * yieldPct, opsDone: finished.length, running: s.ops.filter((o) => o.status === "en_ejecucion").length },
    mantenimiento: { availability: up * 100, mtbf: failures ? hours / failures : null, mttr: failures ? repairH / failures : null, failures },
    abastecimiento: { received: pos.length, open: s.purchases.filter((p) => ["emitida", "en_inspeccion"].includes(p.status)).length },
    calidad: { released, rejected, pending: s.lots.filter((l) => l.quality === "inspeccion" || l.quality === "lista_decision").length },
    wms: { free: SKUS.map((k) => ({ sku: k, qty: s.lots.filter((l) => l.sku === k && l.quality === "liberado" && l.zone !== "Z-AQP" && l.zone !== "Z-TRA").reduce((a, l) => a + lotFree(l), 0) })) },
    tms: { otifOriginal, otifLast, deliveries: done.length, utilization: vehUtil.length ? (vehUtil.reduce((a, x) => a + x, 0) / vehUtil.length) * 100 : null, km: s.trips.reduce((a, t) => a + (t.status === "finalizado" ? t.km : 0), 0) },
    finanzas: { revenue, cogs, expenses, result: revenue - cogs - expenses, cash: b["Caja y bancos"] ?? 0, ar, overdue, margin: revenue ? ((revenue - cogs) / revenue) * 100 : null },
    orquestador: { automation: elig ? (s.stats.autoActs / elig) * 100 : null, events: s.stats.totalEvents, incidents: s.incidents.length, avgResponseSec: resolved.length ? resolved.reduce((a, i) => a + ((i.respondedAt ?? 0) - (i.activatedAt ?? 0) > 0 ? 0 : 0), 0) : null },
  };
}

export function internalView(s: SieState) {
  const opsView = s.ops.filter((o) => o.status !== "terminada" || s.now - o.end < 3 * DAY).map((o) => ({ ...o, progress: opProgress(o, o.sku, s.now) }));
  return { ...s, ops: opsView, events: s.events.slice(0, 200), ledger: s.ledger.slice(0, 60), chats: [], lots: s.lots.filter((l) => l.qty > 0 || s.now - l.mfg < 2 * DAY), demandHistory: { "PRD-001": s.demandHistory["PRD-001"].slice(-30), "PRD-002": s.demandHistory["PRD-002"].slice(-30), "PRD-003": s.demandHistory["PRD-003"].slice(-30) }, decisions: decisions(s), kpis: kpis(s), positions: positions(s), nodes: NODES, nowLabel: `${fDate(s.now)} ${fTime(s.now, true)}` };
}
export type InternalView = ReturnType<typeof internalView>;
