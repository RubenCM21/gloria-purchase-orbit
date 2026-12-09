// A0 Orquestador: event engine, operating clock and automatic coordination (spec 12, 24, 31, 36, 49).
import { ACOPIO, CONVERSION_PER_BOX, MACHINES, MATERIALS, PRODUCTS, SKUS, VEHICLES, ZONES, TANKERS, type Sku } from "./master";
import type { Delivery, Incident, Lot, SieState } from "./types";
import { DAY, HOUR, MIN, at, dayStart } from "./time";
import { budgetAvailable, budgetCommit, budgetExecute, extraCost, log, nextId, notify, post, schedule } from "./core";
import { committedQty, createOp, createPurchase, crewAvailable, dayFor, externalOption, forecast, lifeOk, lineMachinesUp, planDay, supply, take, productionStart, refreshCalendars, runMrp } from "./planning";
import { applyTrip, findTrip, prepPlan, reroute, refreshTrip, buildTrip, transferPlan } from "./logistics";
import { round2 } from "./format";
import { applyIncident, clearIncident } from "./incidents";

/** Incident being processed, so the orchestrator can record alternatives and the selected solution. */
let current: Incident | null = null;
export function withIncident<T>(inc: Incident | null, fn: () => T): T {
  const prev = current; current = inc;
  try { return fn(); } finally { current = prev; }
}
function note(kind: "impact" | "alt" | "sol", text: string): void {
  if (!current) return;
  if (kind === "impact") current.impact.push(text);
  else if (kind === "alt") current.alternatives.push(text);
  else { current.solution = current.solution ? `${current.solution}; ${text}` : text; if (!current.respondedAt) current.respondedAt = Date.now(); }
}

export function simNow(s: SieState, real: number): number {
  return s.clock.running ? s.clock.simAt + (real - s.clock.realAt) * s.clock.speed : s.clock.simAt;
}

export function advanceTo(s: SieState, target: number, maxEvents = 25000): number {
  let n = 0;
  for (;;) {
    let idx = -1;
    for (let i = 0; i < s.agenda.length; i++) { const a = s.agenda[i]; const b = idx >= 0 ? s.agenda[idx] : undefined; if (a && (!b || a.at < b.at || (a.at === b.at && a.id < b.id))) idx = i; }
    const next = idx >= 0 ? s.agenda[idx] : undefined;
    if (!next || next.at > target || n >= maxEvents) break;
    s.agenda.splice(idx, 1);
    s.now = Math.max(s.now, next.at);
    handle(s, next.type, next.ref, next.token);
    orchestrate(s);
    n++;
  }
  s.now = Math.max(s.now, target);
  return n;
}
export function nextEventAt(s: SieState): number | null {
  return s.agenda.reduce<number | null>((m, a) => (m === null || a.at < m ? a.at : m), null);
}

function handle(s: SieState, type: string, ref: string, token?: number): void {
  switch (type) {
    case "DAY_START": return dayStartEv(s);
    case "ACOPIO": return acopio(s);
    case "MILK_INSPECTION": {
      const batch = s.milk.find((b) => b.id === ref);
      if (batch?.quality === "inspeccion") { batch.quality = "conforme"; log(s, "INSPECCION_LECHE_CONFORME", "QMS", batch.id, "Control de leche cruda de 1 h: resultado académico conforme"); }
      return;
    }
    case "TRANSFER_DEPART": {
      const transfer = s.transfers.find((t) => t.id === ref);
      const lot = s.lots.find((l) => l.id === transfer?.lotId);
      const vehicle = s.vehicles.find((v) => v.id === transfer?.vehicleId);
      if (!transfer || !lot || transfer.status !== "programado") return;
      if (vehicle?.status !== "operativo") {
        transfer.depart = Math.max(s.now + HOUR, vehicle?.until ?? s.now + DAY); transfer.arrive = transfer.depart + 2 * DAY;
        schedule(s, transfer.depart, "TRANSFER_DEPART", ref); schedule(s, transfer.arrive, "TRANSFER_ARRIVE", ref); return;
      }
      transfer.status = "en_transito"; lot.zone = "Z-TRA";
      log(s, "TRASLADO_DESPACHADO", "A5", ref, `${lot.id}: Arequipa → Huachipa en ${transfer.vehicleId}; plazo 2 días`);
      return;
    }
    case "TRANSFER_ARRIVE": {
      const transfer = s.transfers.find((t) => t.id === ref);
      const lot = s.lots.find((l) => l.id === transfer?.lotId);
      if (!transfer || !lot || transfer.status !== "en_transito" || transfer.arrive > s.now) return;
      transfer.status = "recibido"; lot.zone = "Z-SEC";
      budgetExecute(s, "TRA", transfer.cost, transfer.cost);
      post(s, `Traslado ${ref}`, [{ account: "Gastos de distribución", debit: transfer.cost }, { account: "Caja y bancos", credit: transfer.cost }]);
      log(s, "TRASLADO_RECIBIDO", "A4", ref, `${lot.qty} cajas recibidas en Huachipa; sin crear inventario adicional`);
      return;
    }
    case "OP_START": return opStart(s, ref, token);
    case "OP_END": return opEnd(s, ref, token);
    case "INSPECTION_DUE": {
      const l = s.lots.find((x) => x.id === ref);
      if (l && l.quality === "inspeccion") { l.quality = "lista_decision"; log(s, "INSPECCION_CUMPLIDA", "QMS", l.id, `Resultados conformes y plazo cumplido: ${l.qty} cajas listas para decisión de Calidad`, { rule: "La fecha prevista no libera automáticamente", decision: "Esperando decisión del responsable" }); }
      return;
    }
    case "PO_ARRIVAL": return poArrival(s, ref, token);
    case "MAT_INSPECTION": return matInspection(s, ref);
    case "PM_START": return pmStart(s, ref);
    case "PM_END": return pmEnd(s, ref);
    case "PM_SANITARY_END": return pmSanitaryEnd(s, ref);
    case "REPAIR_DONE": {
      const ot = s.workOrders.find((w) => w.id === ref && w.token === token);
      if (!ot || ot.status !== "en_ejecucion") return;
      ot.status = "esperando_acreditacion";
      const m = s.machines.find((x) => x.id === ot.machineId);
      if (m) m.status = "esperando_acreditacion";
      log(s, "TIEMPO_REPARACION_CUMPLIDO", "PM", ot.id, `${ot.machineId}: terminó el tiempo estimado; esperando acreditación de reparación y pruebas`, { rule: "No se reanuda solo porque terminó el temporizador" });
      return;
    }
    case "PICK_START": return pickStart(s, ref, token);
    case "PREP_DONE": return prepDone(s, ref, token);
    case "TRIP_DEPART": return tripDepart(s, ref, token);
    case "STOP_ARRIVE": return stopArrive(s, ref, token);
    case "TRIP_RETURN": return tripReturn(s, ref, token);
    case "INCIDENT_ACTIVATE": return activateIncidentById(s, ref);
    case "INCIDENT_END": return endIncident(s, ref);
    default: return;
  }
}

// ---------------- Daily cycle ----------------
function dayStartEv(s: SieState): void {
  const today = dayStart(s.now);
  log(s, "JORNADA_INICIADA", "Reloj", "", "Actualizar demanda, planificación, calendarios y vencimientos");
  for (const q of s.quotes) if ((q.status === "negociacion" || q.status === "pendiente") && q.validUntil < s.now) { q.status = "vencida"; log(s, "COTIZACION_VENCIDA", "A1", q.id, "Vigencia de 7 días cumplida"); }
  for (const inv of s.invoices) {
    if (inv.balance <= 0.004) continue;
    const days = Math.round((dayStart(inv.due) - today) / DAY);
    if (days < 0 && inv.status !== "vencida") { inv.status = "vencida"; notify(s, inv.clientId, `La factura ${inv.id} venció con saldo S/ ${inv.balance.toFixed(2)}.`); }
    else if ([7, 3, 0].includes(days)) notify(s, inv.clientId, `Recordatorio: la factura ${inv.id} vence ${days === 0 ? "hoy" : `en ${days} días`} (saldo S/ ${inv.balance.toFixed(2)}).`);
  }
  for (const p of s.payables) if (p.status === "programada" && p.due <= s.now) {
    p.status = "pagada";
    post(s, `Pago a proveedor ${p.supplier}`, [{ account: "Cuentas por pagar", debit: p.amount }, { account: "Caja y bancos", credit: p.amount }]);
    log(s, "PAGO_PROVEEDOR", "A6", p.id, `Tesorería pagó S/ ${p.amount.toFixed(2)} a ${p.supplier}`, { rule: "Programación automática conforme a facultades" });
  }
  for (const l of s.lots) if (l.qty > 0 && l.expiry < s.now && l.quality !== "rechazado") {
    const loss = l.qty * PRODUCTS[l.sku].stdCost;
    l.quality = "rechazado"; l.zone = "Z-BLO"; l.note = "Vencido"; l.commits = [];
    post(s, `Producto vencido ${l.id}`, [{ account: "Pérdidas por vencimiento", debit: loss }, { account: "Inventario productos terminados", credit: loss }]);
    log(s, "PRODUCTO_VENCIDO", "A4", l.id, `${l.qty} cajas excluidas por vencimiento`);
  }
  s.lots = s.lots.filter((l) => l.qty > 0 || s.now - l.mfg < 10 * DAY);
  s.crewsOut = s.crewsOut.filter((c) => c.until > s.now);
  s.ops = s.ops.filter((o) => !(["terminada", "cancelada"].includes(o.status) && s.now - o.end > 12 * DAY));
  s.workOrders = s.workOrders.filter((w) => !(w.status === "cerrada" && s.now - w.estEnd > 20 * DAY));
  s.purchases = s.purchases.filter((p) => !(["conforme", "rechazada"].includes(p.status) && s.now - p.eta > 20 * DAY));
  s.payables = s.payables.filter((p) => !(p.status === "pagada" && s.now - p.due > 20 * DAY));
  for (const m of s.machines) {
    if (m.status === "operativa" && m.condition < 60 && !s.workOrders.some((w) => w.machineId === m.id && w.status !== "cerrada")) {
      m.nextPm = today; schedule(s, at(today, 22), "PM_START", m.id);
      log(s, "MANTENIMIENTO_POR_CONDICION", "PM", m.id, `Índice de condición ${Math.round(m.condition)} < 60: intervención programada a las 22:00`);
    }
  }
  for (const sku of SKUS) {
    const f = forecast(s, sku, today);
    const qty = s.orders.filter((o) => dayStart(o.created) === today - DAY).reduce((a, o) => a + (o.lines.find((l) => l.sku === sku)?.qty ?? 0), 0);
    s.demandHistory[sku].push({ day: today - DAY, qty, forecast: f });
    if (s.demandHistory[sku].length > 120) s.demandHistory[sku].shift();
  }
  planDay(s, today);
  schedule(s, today + DAY, "DAY_START", "");
}

function acopio(s: SieState): void {
  const day = dayStart(s.now);
  const old = s.milk.filter((b) => s.now - b.received > 24 * HOUR && b.quality !== "rechazado");
  const lost = old.reduce((a, b) => a + b.liters, 0);
  if (lost > 0) { s.milk = s.milk.filter((b) => !old.includes(b) && b.quality !== "rechazado"); post(s, "Merma leche cruda > 24 h", [{ account: "Costo de no calidad", debit: round2(lost * 1.7) }, { account: "Inventario materiales", credit: round2(lost * 1.7) }]); }
  const todayOps = s.ops.filter((o) => dayStart(o.start) === day && ["planificada", "esperando"].includes(o.status) && o.realCost === 0);
  const need = todayOps.reduce((a, o) => a + o.qty * PRODUCTS[o.sku].milkL, 0) - s.milk.filter((b) => b.quality === "conforme" || b.quality === "inspeccion").reduce((a, b) => a + b.liters, 0);
  let left = Math.max(0, Math.ceil(need));
  let total = 0;
  let tankerCapacity = TANKERS.reduce((a, t) => a + t.liters, 0);
  for (const c of ACOPIO) {
    if (left <= 0) break;
    const cut = s.acopioCut[c.id];
    const cap = cut && cut.until > s.now ? Math.min(c.cap, cut.liters) : c.cap;
    const q = Math.min(cap, left, tankerCapacity);
    if (q <= 0) continue;
    left -= q; total += q; tankerCapacity -= q;
    const id = nextId(s, "LC");
    s.milk.push({ id, liters: q, received: s.now, center: c.id, quality: "inspeccion" });
    schedule(s, s.now + HOUR, "MILK_INSPECTION", id);
    log(s, "INSPECCION_LECHE_INICIADA", "QMS", id, `${q} L recibidos: control de 1 h antes de fabricar`);
  }
  if (total > 0) {
    const cost = round2(total * 1.7);
    s.payables.push({ id: nextId(s, "CP"), supplier: "Centros de acopio", source: "Leche cruda", amount: cost, due: s.now + 15 * DAY, status: "programada", created: s.now });
    post(s, "Recepción de leche cruda", [{ account: "Inventario materiales", debit: cost }, { account: "Cuentas por pagar", credit: cost }]);
    budgetExecute(s, "PRO", cost);
  }
  if (total > 0) log(s, "ACOPIO_PROGRAMADO", "A3", "Leche cruda", `Recojo ${Math.round(total).toLocaleString("es-PE")} L para las OP del día (control rápido 1 h, resultado sintético conforme)`, { rule: "Recoger según necesidad productiva, no toda la capacidad" });
  if (left > 0) {
    log(s, "SUMINISTRO_INSUFICIENTE", "A3", "Leche cruda", `Faltan ${Math.round(left)} L: se comunica la restricción a Planeamiento`);
    note("impact", `Faltan ${Math.round(left)} L de leche cruda`);
  }
  if (!s.agenda.some((a) => a.type === "ACOPIO" && a.at === at(day + DAY, 4))) schedule(s, at(day + DAY, 4), "ACOPIO", "");
}

// ---------------- Production (MES) ----------------
function milkAvailable(s: SieState): number { return s.milk.filter((b) => b.received <= s.now && b.quality === "conforme").reduce((a, b) => a + b.liters, 0); }
function consumeMilk(s: SieState, liters: number): void {
  let left = liters;
  for (const b of [...s.milk].filter((b) => b.quality === "conforme").sort((a, c) => a.received - c.received)) { if (left <= 0) break; const q = Math.min(b.liters, left); b.liters -= q; left -= q; }
  s.milk = s.milk.filter((b) => b.liters > 0.5);
}
function retryLater(s: SieState, opId: string, reason: string): void {
  const op = s.ops.find((o) => o.id === opId);
  if (!op) return;
  op.status = "esperando"; op.reason = reason; op.token += 1;
  const nextT = productionStart(s, op.sku, op.qty - op.produced, s.now + HOUR, op.shift, op.id);
  op.start = nextT; op.end = nextT + op.remainingH * HOUR; op.day = dayStart(nextT);
  schedule(s, nextT, "OP_START", op.id, op.token);
}
function opStart(s: SieState, id: string, token?: number): void {
  const op = s.ops.find((o) => o.id === id);
  if (!op || op.token !== token || !["planificada", "esperando", "interrumpida"].includes(op.status)) return;
  const p = PRODUCTS[op.sku];
  const mach = lineMachinesUp(s, op.sku);
  if (!mach.ok) return retryLater(s, op.id, `Equipos no habilitados: ${mach.down.join(", ")}`);
  if (s.ops.some((o) => o.sku === op.sku && o.status === "en_ejecucion" && o.id !== op.id)) return retryLater(s, op.id, "Línea ocupada por otra OP");
  if (crewAvailable(s, op.sku, s.now) < p.crew) return retryLater(s, op.id, `Personal insuficiente en ${p.short} (${crewAvailable(s, op.sku, s.now)}/${p.crew})`);
  const h = new Date(s.now - 5 * HOUR).getUTCHours();
  if (h < (op.shift === 0 ? 6 : 14) || s.now + op.remainingH * HOUR > at(dayStart(s.now), op.shift === 0 ? 13 : 21)) return retryLater(s, op.id, "Fuera de turno productivo");
  if (op.produced === 0 && op.realCost === 0) {
    const milkNeed = op.qty * p.milkL;
    const shortMats = MATERIALS.filter((m) => m.id !== "MAT-LECHE" && (m.per[op.sku] ?? 0) > 0 && (s.materials.find((x) => x.id === m.id)?.qty ?? 0) < (m.per[op.sku] ?? 0) * op.qty);
    if (milkAvailable(s) < milkNeed * 0.999) {
      log(s, "NECESIDAD_MATERIAL_DETECTADA", "A2", op.id, `Leche cruda insuficiente (${Math.round(milkAvailable(s))} / ${Math.round(milkNeed)} L)`);
      acopio(s);
      return retryLater(s, op.id, "Esperando leche cruda");
    }
    if (shortMats.length) {
      for (const m of shortMats) {
        log(s, "NECESIDAD_MATERIAL_DETECTADA", "A2", op.id, `Falta ${m.name}`, { next: "Activar Abastecimiento" });
        if (!s.purchases.some((po) => po.materialId === m.id && ["emitida", "esperando_decision", "recibida", "en_inspeccion"].includes(po.status))) createPurchase(s, m.id, Math.max(m.minLot, Math.ceil(((m.per[op.sku] ?? 0) * op.qty * 3) / m.minLot) * m.minLot), true, "Reposición urgente por faltante");
      }
      return retryLater(s, op.id, `Esperando materiales: ${shortMats.map((m) => m.name).join(", ")}`);
    }
    consumeMilk(s, milkNeed);
    let matCost = milkNeed * 1.7;
    for (const m of MATERIALS) {
      const per = m.per[op.sku] ?? 0;
      if (m.id === "MAT-LECHE" || per === 0) continue;
      const st = s.materials.find((x) => x.id === m.id);
      if (st) st.qty -= per * op.qty;
      matCost += per * op.qty * m.price;
    }
    op.realCost = round2(matCost);
    post(s, `Consumo de materiales ${op.id}`, [{ account: "Producción en proceso", debit: matCost }, { account: "Inventario materiales", credit: matCost }]);
  }
  op.status = "en_ejecucion"; op.runFrom = s.now; op.reason = ""; op.token += 1;
  op.start = op.produced === 0 ? s.now : op.start; op.end = s.now + op.remainingH * HOUR;
  schedule(s, op.end, "OP_END", op.id, op.token);
  s.stats.autoActs += 1;
  log(s, "OP_INICIADA", "A2", op.id, `${p.short}: ${op.qty} cajas, término estimado ${new Date(op.end - 5 * HOUR).toISOString().slice(11, 16)}`, { rule: "Capacidad, materiales, personal y equipos verificados", next: "OP_TERMINADA" });
}
export function opProgress(op: { status: string; produced: number; runFrom: number | null; qty: number }, sku: Sku, now: number): number {
  if (op.status !== "en_ejecucion" || op.runFrom === null) return op.produced;
  return Math.min(op.qty, op.produced + ((now - op.runFrom) / HOUR) * PRODUCTS[sku].rate);
}
export function interruptOps(s: SieState, machineId: string): void {
  for (const op of s.ops.filter((o) => o.status === "en_ejecucion" && PRODUCTS[o.sku].machines.includes(machineId))) {
    op.produced = Math.floor(opProgress(op, op.sku, s.now));
    op.remainingH = Math.max(0, (op.qty - op.produced) / PRODUCTS[op.sku].rate);
    op.status = "interrumpida"; op.runFrom = null; op.token += 1; op.reason = `Falla en ${machineId}; avance conservado`;
    log(s, "OP_INTERRUMPIDA", "A2", op.id, `${op.produced}/${op.qty} cajas fabricadas; el material en proceso queda identificado para Calidad`);
    note("impact", `${op.id} interrumpida (${op.produced}/${op.qty})`);
  }
}
function opEnd(s: SieState, id: string, token?: number): void {
  const op = s.ops.find((o) => o.id === id);
  if (!op || op.token !== token || op.status !== "en_ejecucion") return;
  const p = PRODUCTS[op.sku];
  const runH = op.qty / p.rate;
  op.produced = op.qty; op.status = "terminada"; op.runFrom = null; op.remainingH = 0;
  const good = op.expectedGood; op.scrap = op.qty - good;
  const zoneId = p.cold ? "Z-QMS-F" : "Z-QMS-S";
  const zone = ZONES.find((z) => z.id === zoneId);
  const used = s.lots.filter((l) => l.zone === zoneId && l.qty > 0).reduce((a, l) => a + Math.ceil(l.qty / PRODUCTS[l.sku].perPallet), 0);
  const pallets = Math.ceil(good / p.perPallet);
  const placed = zone && used + pallets > zone.cap ? (p.cold ? "Z-STF" : "Z-REC") : zoneId;
  if (placed !== zoneId) log(s, "ALMACEN_SATURADO", "A4", zoneId, `Zona ${zoneId} sin espacio; ubicación compatible alternativa ${placed}`);
  const lot: Lot = { id: `LT-${p.short.slice(0, 3).toUpperCase()}-${String(s.seq + 1).padStart(4, "0")}`, sku: op.sku, qty: good, initialQty: good, mfg: s.now, expiry: s.now + p.shelfDays * DAY, quality: "inspeccion", releaseDue: s.now + p.inspectionH * HOUR, zone: placed, origin: op.id, commits: op.commits.map((c) => ({ ...c })) };
  s.seq += 1;
  s.lots.push(lot); op.lotId = lot.id; op.commits = [];
  schedule(s, lot.releaseDue, "INSPECTION_DUE", lot.id);
  const conv = round2(CONVERSION_PER_BOX[op.sku] * op.qty);
  op.realCost = round2(op.realCost + conv);
  post(s, `Conversión ${op.id}`, [{ account: "Producción en proceso", debit: conv }, { account: "Caja y bancos", credit: conv }]);
  post(s, `Producto terminado ${lot.id}`, [{ account: "Inventario productos terminados", debit: op.realCost }, { account: "Producción en proceso", credit: op.realCost }]);
  budgetExecute(s, "PRO", conv);
  for (const mid of p.machines) { const m = s.machines.find((x) => x.id === mid); if (m) { m.hours += runH; m.condition = Math.max(30, m.condition - runH * 0.35); } }
  log(s, "OP_TERMINADA", "A2", op.id, `${good} cajas conformes previstas, merma normal ${op.scrap}`, { next: "Recepción WMS e inspección QMS" });
  log(s, "LOTE_RECIBIDO", "A4", lot.id, `Inventario físico en inspección (${placed}); no disponible para venta`, { next: `Inspección ${p.inspectionH >= 24 ? p.inspectionH / 24 + " días" : p.inspectionH + " h"}` });
}

// ---------------- Purchasing ----------------
function poArrival(s: SieState, id: string, token?: number): void {
  const po = s.purchases.find((p) => p.id === id);
  if (!po || po.status !== "emitida" || po.token !== token) return;
  po.status = "en_inspeccion";
  const st = s.materials.find((m) => m.id === po.materialId);
  if (st) st.inInspection += po.qty;
  log(s, "MATERIAL_RECIBIDO", "A4", po.id, `${po.qty.toLocaleString("es-PE")} und recibidas; inspección de envases 2 h`);
  schedule(s, s.now + 2 * HOUR, "MAT_INSPECTION", po.id);
}
function matInspection(s: SieState, id: string): void {
  const po = s.purchases.find((p) => p.id === id);
  if (!po || po.status !== "en_inspeccion") return;
  po.status = "conforme";
  const st = s.materials.find((m) => m.id === po.materialId);
  if (st) { st.inInspection -= po.qty; st.qty += po.qty; }
  s.payables.push({ id: nextId(s, "CP"), supplier: po.supplierId, source: po.id, amount: po.total, due: s.now + 30 * DAY, status: "programada", created: s.now });
  post(s, `Recepción conforme ${po.id}`, [{ account: "Inventario materiales", debit: po.total }, { account: "Cuentas por pagar", credit: po.total }]);
  budgetExecute(s, "PRO", po.total, po.total);
  log(s, "COTEJO_CONFORME", "A6", po.id, "Orden de compra, recepción conforme y factura coinciden (tolerancia cero)", { decision: "Obligación registrada y pago programado a 30 días" });
  for (const op of s.ops.filter((o) => o.status === "esperando" && o.reason.startsWith("Esperando materiales"))) { op.token += 1; schedule(s, s.now, "OP_START", op.id, op.token); }
}

// ---------------- Maintenance ----------------
function pmStart(s: SieState, machineId: string): void {
  const m = s.machines.find((x) => x.id === machineId);
  const mm = MACHINES.find((x) => x.id === machineId);
  if (!m || !mm) return;
  if (m.status !== "operativa") { m.nextPm = dayStart(s.now) + DAY; schedule(s, at(m.nextPm, 22), "PM_START", m.id); return; }
  const kind = m.condition < 60 ? "condicion" : "preventivo";
  const ot = { id: nextId(s, "OT"), machineId, kind: kind as "preventivo" | "condicion", start: s.now, estEnd: s.now + mm.pmHours * HOUR, status: "en_ejecucion" as const, cost: round2(mm.pmHours * 35 * 2 + 150), sanitaryMin: 0, note: "Registro simulado del técnico de turno", token: 1 };
  s.workOrders.push(ot);
  m.status = "mantenimiento"; m.otId = ot.id; m.availableAgain = ot.estEnd + 0.5 * HOUR;
  interruptOps(s, m.id);
  refreshCalendars(s);
  schedule(s, ot.estEnd, "PM_END", ot.id);
  log(s, "OT_GENERADA", "PM", ot.id, `${kind === "preventivo" ? "Preventivo" : "Por condición"} ${machineId} (${mm.pmHours} h + control sanitario 30 min)`);
}
function pmEnd(s: SieState, otId: string): void {
  const ot = s.workOrders.find((w) => w.id === otId);
  if (!ot || ot.status !== "en_ejecucion") return;
  ot.status = "esperando_sanitaria"; ot.sanitaryMin = 30;
  const m = s.machines.find((x) => x.id === ot.machineId);
  if (m) m.status = "esperando_sanitaria";
  schedule(s, s.now + 0.5 * HOUR, "PM_SANITARY_END", ot.id);
  log(s, "CONTROL_SANITARIO_INICIADO", "QMS", ot.id, "Revisión rutinaria pospreventivo: 30 min; equipo aún bloqueado");
}
function pmSanitaryEnd(s: SieState, otId: string): void {
  const ot = s.workOrders.find((w) => w.id === otId);
  if (!ot || ot.status !== "esperando_sanitaria" || ot.kind === "correctivo") return;
  ot.status = "cerrada";
  const m = s.machines.find((x) => x.id === ot.machineId);
  const mm = MACHINES.find((x) => x.id === ot.machineId);
  if (m && mm) { m.status = "operativa"; m.condition = 98; m.otId = null; m.availableAgain = null; m.nextPm = at(dayStart(s.now) + mm.pmDays * DAY, 22); schedule(s, m.nextPm, "PM_START", m.id); }
  budgetExecute(s, "MAN", ot.cost);
  post(s, `Mantenimiento ${ot.id}`, [{ account: "Gastos de mantenimiento", debit: ot.cost }, { account: "Caja y bancos", credit: ot.cost }]);
  log(s, "EQUIPO_HABILITADO", "PM", ot.machineId, "Preventivo y control sanitario rutinario conformes (registro académico)");
  refreshCalendars(s);
}

// ---------------- WMS / TMS execution ----------------
function deliveriesOf(s: SieState, tripId: string): Delivery[] {
  const t = s.trips.find((x) => x.id === tripId);
  return t ? t.stops.map((st) => s.deliveries.find((d) => d.id === st.deliveryId)).filter((d): d is Delivery => !!d) : [];
}
/** Converts commitments into physical reservations on released lots (FEFO, shelf life at destination). */
function ensurePhysical(s: SieState, d: Delivery): boolean {
  const picks: Delivery["picks"] = [];
  for (const line of d.lines) {
    let need = line.qty;
    const mine = s.lots.filter((l) => l.sku === line.sku && l.quality === "liberado" && l.zone !== "Z-AQP" && l.zone !== "Z-TRA" && lifeOk(l, d.date) && l.commits.some((c) => c.deliveryId === d.id)).sort((a, b) => a.expiry - b.expiry);
    for (const l of mine) { const c = l.commits.filter((x) => x.deliveryId === d.id).reduce((a, x) => a + x.qty, 0); const q = Math.min(c, need, l.qty); if (q > 0) { picks.push({ lotId: l.id, sku: line.sku, qty: q }); need -= q; } }
    if (need > 0) {
      // Swap: free released stock replaces commitments that are not yet released.
      for (const l of s.lots.filter((x) => x.sku === line.sku && x.quality === "liberado" && x.zone !== "Z-AQP" && x.zone !== "Z-TRA" && lifeOk(x, d.date)).sort((a, b) => a.expiry - b.expiry)) {
        if (need <= 0) break;
        const free = l.qty - committedQty(l.commits);
        const q = Math.min(free, need);
        if (q <= 0) continue;
        l.commits.push({ orderId: d.orderId, deliveryId: d.id, qty: q });
        picks.push({ lotId: l.id, sku: line.sku, qty: q }); need -= q;
        releaseFutureCommits(s, d.id, line.sku, q);
      }
    }
    if (need > 0) return false;
  }
  d.picks = picks;
  return true;
}
function releaseFutureCommits(s: SieState, deliveryId: string, sku: Sku, qty: number): void {
  let left = qty;
  for (const l of s.lots.filter((x) => x.sku === sku && x.quality !== "liberado")) {
    for (const c of l.commits) if (c.deliveryId === deliveryId && left > 0) { const q = Math.min(c.qty, left); c.qty -= q; left -= q; }
    l.commits = l.commits.filter((c) => c.qty > 0);
  }
  for (const o of s.ops.filter((x) => x.sku === sku)) {
    for (const c of o.commits) if (c.deliveryId === deliveryId && left > 0) { const q = Math.min(c.qty, left); c.qty -= q; left -= q; }
    o.commits = o.commits.filter((c) => c.qty > 0);
  }
}
function pickStart(s: SieState, tripId: string, token?: number): void {
  const trip = s.trips.find((t) => t.id === tripId);
  if (!trip || trip.token !== token || trip.status !== "planificado") return;
  const ds = deliveriesOf(s, tripId);
  const failed = ds.filter((d) => !ensurePhysical(s, d));
  for (const d of failed) {
    trip.stops = trip.stops.filter((st) => st.deliveryId !== d.id);
    d.tripId = null; d.risk = "Producto liberado insuficiente al iniciar la preparación";
    log(s, "COMPROMISO_EN_RIESGO", "A4", d.id, "No hay producto liberado suficiente para la preparación", { next: "Coordinar alternativas" });
  }
  const ok = ds.filter((d) => !failed.includes(d));
  if (!ok.length) { trip.status = "cancelado"; return; }
  if (failed.length) { const b = buildTrip(s, trip.date, ok, trip.driverId, s.now); if (b) { refreshTrip(s, trip, b); s.agenda = s.agenda.filter((a) => !(a.ref === trip.id && a.type === "PICK_START")); } }
  const plan = prepPlan(s, trip);
  for (const d of ok) { d.prep = "picking"; d.pickStart = s.now; d.pickEnd = plan.pickEnd; d.packEnd = plan.packEnd; d.loadEnd = plan.loadEnd; d.risk = null; }
  schedule(s, plan.loadEnd, "PREP_DONE", trip.id, trip.token);
  s.stats.autoActs += 1;
  log(s, "OLA_PICKING_PROGRAMADA", "A4", trip.id, `Ola por viaje ${trip.id}: ${ok.length} entrega(s), FEFO con vida útil en destino`, { next: "Picking → packing → staging → carga" });
}
function prepDone(s: SieState, tripId: string, token?: number): void {
  const trip = s.trips.find((t) => t.id === tripId);
  if (!trip || trip.token !== token) return;
  for (const d of deliveriesOf(s, tripId)) if (d.prep === "picking") d.prep = "cargado";
  log(s, "CARGA_CONFIRMADA", "A4", trip.id, `Pedido preparado y cargado según secuencia de paradas (${trip.pallets} pallets)`);
}
export function tripDepart(s: SieState, tripId: string, token?: number): void {
  const trip = s.trips.find((t) => t.id === tripId);
  if (!trip || trip.token !== token || trip.status !== "planificado") return;
  const ds = deliveriesOf(s, tripId);
  const veh = s.vehicles.find((v) => v.id === trip.vehicleId);
  const drv = s.drivers.find((d) => d.id === trip.driverId);
  if (veh && veh.status !== "operativo") {
    const alt = s.vehicles.find((v) => v.status === "operativo" && v.id !== veh.id && !s.trips.some((t) => t.vehicleId === v.id && t.date === trip.date && t.status !== "cancelado" && t.id !== trip.id) && fitsTrip(v.id, trip));
    note("alt", "Vehículo de respaldo disponible"); note("alt", "Transportista externo");
    if (alt) { log(s, "SOLUCION_SELECCIONADA", "A5", trip.id, `${veh.id} indisponible: se asigna ${alt.id}`); note("sol", `Vehículo de respaldo ${alt.id}`); trip.vehicleId = alt.id; }
    else { trip.depart = s.now + HOUR; trip.token += 1; schedule(s, trip.depart, "TRIP_DEPART", trip.id, trip.token); log(s, "COMPROMISO_EN_RIESGO", "A5", trip.id, "Sin vehículo compatible: salida reprogramada 1 h"); return; }
  }
  if (drv && !drv.available) {
    const alt = s.drivers.find((d) => d.available && !s.trips.some((t) => t.driverId === d.id && t.date === trip.date && t.status !== "cancelado"));
    if (alt) { trip.driverId = alt.id; log(s, "SOLUCION_SELECCIONADA", "A5", trip.id, `Conductor reemplazado por ${alt.id}`); note("sol", `Conductor de respaldo ${alt.id}`); }
  }
  const notReady = ds.filter((d) => d.prep !== "cargado" || d.picks.some((p) => s.lots.find((l) => l.id === p.lotId)?.quality !== "liberado"));
  if (notReady.length) {
    for (const d of notReady) {
      if (d.prep === "picking") { trip.depart = Math.max(s.now + 15 * MIN, d.loadEnd ?? s.now); trip.token += 1; schedule(s, trip.depart, "TRIP_DEPART", trip.id, trip.token); log(s, "SALIDA_REPROGRAMADA", "A5", trip.id, "Preparación en curso: salida al terminar la carga"); return; }
      trip.stops = trip.stops.filter((st) => st.deliveryId !== d.id); d.tripId = null; d.prep = "pendiente"; d.picks = [];
      d.risk = "Producto no liberado o no preparado a la hora de salida";
      log(s, "COMPROMISO_EN_RIESGO", "A5", d.id, "Productos no liberados no pueden despacharse");
    }
  }
  const go = ds.filter((d) => !notReady.includes(d));
  if (!go.length) { trip.status = "cancelado"; return; }
  if (notReady.length) { const b = buildTrip(s, trip.date, go, trip.driverId, s.now); if (b) { trip.legs = b.legs; trip.stops = b.stops; trip.returnAt = b.returnAt; trip.km = b.km; } }
  // Goods issue: physical inventory decreases only now.
  for (const d of go) {
    let cogs = 0;
    for (const p of d.picks) {
      const l = s.lots.find((x) => x.id === p.lotId);
      if (!l) continue;
      l.qty -= p.qty; cogs += p.qty * PRODUCTS[l.sku].stdCost;
      for (const c of l.commits) if (c.deliveryId === d.id) c.qty = Math.max(0, c.qty - p.qty);
      l.commits = l.commits.filter((c) => c.qty > 0);
    }
    post(s, `Salida de mercancías ${d.id}`, [{ account: "Mercadería en tránsito", debit: cogs }, { account: "Inventario productos terminados", credit: cogs }]);
    d.prep = "despachado"; d.transport = "en_transito";
    notify(s, d.clientId, `Tu entrega ${d.id} salió de planta en ${trip.vehicleId}. ETA ${new Date((trip.stops.find((st) => st.deliveryId === d.id)?.arrive ?? s.now) - 5 * HOUR).toISOString().slice(11, 16)}. Guía de remisión simulada GR-${d.id}.`);
  }
  trip.status = "en_ruta"; trip.depart = s.now; trip.token += 1;
  trip.stops.forEach((st, i) => schedule(s, st.arrive, "STOP_ARRIVE", `${trip.id}:${i}`, trip.token));
  schedule(s, trip.returnAt, "TRIP_RETURN", trip.id, trip.token);
  log(s, "VEHICULO_DESPACHADO", "A5", trip.id, `${trip.vehicleId} salió con ${go.length} entrega(s); seguimiento GPS/IoT simulado`, { next: "Telemetría y ETA" });
}
function fitsTrip(vid: string, trip: { kg: number; pallets: number; cold: boolean }): boolean {
  const v = VEHICLES.find((x) => x.id === vid);
  return !!v && v.kg >= trip.kg && v.pallets >= trip.pallets && (!trip.cold || v.cold);
}
function stopArrive(s: SieState, ref: string, token?: number): void {
  const [tid, idx] = ref.split(":");
  const trip = s.trips.find((t) => t.id === tid);
  if (!trip || trip.token !== token) return;
  const st = trip.stops[Number(idx)];
  if (!st) return;
  st.done = true;
  const d = s.deliveries.find((x) => x.id === st.deliveryId);
  if (!d || d.transport === "entregado") return;
  d.transport = "en_destino"; d.arrivedAt = s.now;
  log(s, "LLEGADA_GPS", "A5", d.id, "Vehículo en destino (geocerca). Una llegada GPS no equivale a entrega: esperando constancia");
  notify(s, d.clientId, `El vehículo llegó a tu dirección para la entrega ${d.id}. Se registrará la constancia de recepción.`);
}
function tripReturn(s: SieState, id: string, token?: number): void {
  const trip = s.trips.find((t) => t.id === id);
  if (!trip || trip.token !== token || trip.status !== "en_ruta") return;
  trip.status = "finalizado";
  budgetExecute(s, "TRA", trip.cost);
  post(s, `Costo de viaje ${trip.id}`, [{ account: "Gastos de distribución", debit: trip.cost }, { account: "Caja y bancos", credit: trip.cost }]);
  log(s, "VIAJE_FINALIZADO", "A5", trip.id, `Retorno a planta · ${trip.km} km · costo S/ ${trip.cost.toFixed(2)}`);
}

// ---------------- Orchestrator: protect commitments ----------------
function coverage(s: SieState, d: Delivery, sku: Sku): number {
  const cutoff = d.pickStart ?? at(d.date, 4);
  let ok = 0;
  for (const l of s.lots) for (const c of l.commits) if (c.deliveryId === d.id && l.sku === sku) {
    if ((l.quality === "liberado" && ((l.zone !== "Z-AQP" && l.zone !== "Z-TRA") || (s.transfers.find((t) => t.lotId === l.id)?.arrive ?? Infinity) <= cutoff)) || ((l.quality === "inspeccion" || l.quality === "lista_decision") && l.releaseDue <= cutoff)) ok += Math.min(c.qty, l.qty);
  }
  for (const o of s.ops) for (const c of o.commits) if (c.deliveryId === d.id && o.sku === sku) {
    if (["planificada", "liberada", "en_ejecucion", "esperando"].includes(o.status) && o.end + PRODUCTS[sku].inspectionH * HOUR <= cutoff && dayStart(o.end) < d.date) ok += c.qty;
  }
  return ok;
}
function dropCommits(s: SieState, d: Delivery, sku: Sku): void {
  const cutoff = d.pickStart ?? at(d.date, 4);
  for (const l of s.lots) if (l.sku === sku) l.commits = l.commits.filter((c) => c.deliveryId !== d.id || l.quality === "liberado" || ((l.quality === "inspeccion" || l.quality === "lista_decision") && l.releaseDue <= cutoff));
  for (const o of s.ops) if (o.sku === sku) o.commits = o.commits.filter((c) => c.deliveryId !== d.id || (["planificada", "liberada", "en_ejecucion", "esperando"].includes(o.status) && o.end + PRODUCTS[sku].inspectionH * HOUR <= cutoff && dayStart(o.end) < d.date));
}
export function commitChunk(s: SieState, d: Delivery, c: { kind: string; ref: string; sku: Sku; qty: number; slot?: { day: number; shift: 0 | 1 } }): void {
  const cm = { orderId: d.orderId, deliveryId: d.id, qty: c.qty };
  if (c.kind === "lote") {
    const lot = s.lots.find((l) => l.id === c.ref);
    if (!lot) return;
    lot.commits.push(cm);
    if (lot.zone === "Z-AQP" && !s.transfers.some((t) => t.lotId === lot.id && t.status !== "recibido")) {
      const plan = transferPlan(s, lot);
      if (!plan) throw new Error("Sin capacidad logística para trasladar desde Arequipa");
      const transfer = { id: nextId(s, "TR"), lotId: lot.id, ...plan, status: "programado" as const };
      s.transfers.push(transfer); budgetCommit(s, "TRA", transfer.cost);
      schedule(s, transfer.depart, "TRANSFER_DEPART", transfer.id); schedule(s, transfer.arrive, "TRANSFER_ARRIVE", transfer.id);
      log(s, "TRASLADO_PROGRAMADO", "A5", transfer.id, `${lot.id}: vehículo ${plan.vehicleId}, recepción en 2 días desde salida`);
    }
  }
  else if (c.kind === "op") s.ops.find((o) => o.id === c.ref)?.commits.push(cm);
  else if (c.kind === "ctp" && c.slot) { const op = createOp(s, c.sku, c.slot.day, c.slot.shift, c.qty / 0.99 + 1, "ctp", `Capacidad adicional para ${d.orderId}`); op.commits.push({ ...cm, qty: Math.min(c.qty, op.expectedGood) }); }
}
export function orchestrate(s: SieState): void {
  runMrp(s);
  refreshCalendars(s);
  for (const d of s.deliveries) {
    if (d.prep !== "pendiente" || d.transport !== "planificado" || d.proposal) continue;
    let resolved = true;
    for (const line of d.lines) {
      const have = coverage(s, d, line.sku);
      if (have >= line.qty) continue;
      dropCommits(s, d, line.sku);
      const short = line.qty - coverage(s, d, line.sku);
      note("impact", `${d.id}: faltan ${short} cajas de ${PRODUCTS[line.sku].short}`);
      log(s, "COMPROMISO_EN_RIESGO", "A0", d.id, `Suministro comprometido ya no llega a tiempo (${short} cajas ${PRODUCTS[line.sku].short})`, { rule: "Proteger pedidos confirmados", next: "Coordinar alternativas" });
      const chunks = supply(s, line.sku, d.date).filter((c) => dayFor(s, c, d.window) <= d.date);
      const t1 = take(s, chunks, short, d.window);
      note("alt", "Otros lotes y OP con cantidad libre");
      if (t1.day !== null && t1.day <= d.date) { for (const c of t1.used) commitChunk(s, d, c); note("sol", `${d.id}: reasignado a suministro libre`); log(s, "SOLUCION_SELECCIONADA", "A2", d.id, "Reasignado a lotes/OP con cantidad libre sin afectar otros compromisos"); continue; }
      const ctp = supply(s, line.sku, d.date, { ctp: true }).filter((c) => c.kind === "ctp" && dayFor(s, c, d.window) <= d.date);
      note("alt", "Nueva OP en turno disponible (CTP)");
      const t2 = take(s, [...chunks, ...ctp], short, d.window);
      if (t2.day !== null && t2.day <= d.date) { for (const c of t2.used) commitChunk(s, d, c); note("sol", `${d.id}: nueva OP por capacidad adicional`); log(s, "SOLUCION_SELECCIONADA", "A2", d.id, "Nueva OP en turno libre para proteger la fecha comprometida"); continue; }
      const ext = externalOption(s, line.sku, short);
      note("alt", "Tercerización productiva homologada");
      if (ext && ext.availableAt <= at(d.date, d.window[0] - 3) && ext.cost <= 10000 && ext.cost <= budgetAvailable(s, "CON")) {
        const p = PRODUCTS[line.sku];
        const lot: Lot = { id: `LT-EXT-${String(s.seq + 1).padStart(4, "0")}`, sku: line.sku, qty: short, initialQty: short, mfg: s.now + (ext.availableAt - s.now - p.inspectionH * HOUR), expiry: s.now + p.shelfDays * DAY, quality: "inspeccion", releaseDue: ext.availableAt, zone: p.cold ? "Z-QMS-F" : "Z-QMS-S", origin: ext.supplier, commits: [{ orderId: d.orderId, deliveryId: d.id, qty: short }], note: "Suministro de tercero homologado" };
        s.seq += 1; s.lots.push(lot); schedule(s, lot.releaseDue, "INSPECTION_DUE", lot.id);
        extraCost(s, "A3", `Tercerización ${ext.supplier} (${short} cajas)`, ext.cost, "CON", current?.id);
        note("sol", `${d.id}: tercerización ${ext.supplier} S/ ${ext.cost.toFixed(2)}`);
        log(s, "SOLUCION_SELECCIONADA", "A3", d.id, `Contratado ${ext.supplier}: ${short} cajas, S/ ${ext.cost.toFixed(2)}`, { rule: "Tercerización automática hasta S/ 10,000 por incidencia" });
        continue;
      }
      resolved = false;
    }
    if (!resolved) proposeNewDate(s, d, "No existe suministro factible para la fecha acordada");
  }
  // Deliveries without a trip: assign or propose.
  for (const d of s.deliveries) {
    if (d.tripId || d.prep !== "pendiente" || d.transport !== "planificado" || d.proposal) continue;
    const plan = d.date >= dayStart(s.now) ? findTrip(s, d, d.date) : null;
    if (plan && (d.risk === null || d.lines.every((l) => coverage(s, d, l.sku) >= l.qty))) { applyTrip(s, d, plan); d.risk = null; }
    else proposeNewDate(s, d, d.risk ?? "Sin vehículo o conductor factible en la fecha");
  }
}
export function earliestFor(s: SieState, d: { date: number; window: [number, number]; lines: { sku: Sku; qty: number }[] }, excludeDelivery?: string): number | null {
  let day = Math.max(dayStart(s.now), d.date);
  for (const l of d.lines) {
    const t = take(s, supply(s, l.sku, d.date, { ctp: true }), l.qty, d.window);
    if (t.day === null) return null;
    day = Math.max(day, t.day);
  }
  return day;
}
function proposeNewDate(s: SieState, d: Delivery, reason: string): void {
  if (d.proposal) return;
  let day = earliestFor(s, d) ?? dayStart(s.now) + 21 * DAY;
  if (day <= d.date) day = d.date + DAY;
  for (let i = 0; i < 21; i++) { if (findTrip(s, d, day)) break; day += DAY; }
  d.proposal = { date: day, reason };
  d.risk = reason;
  note("sol", `${d.id}: nueva fecha propuesta al cliente`);
  log(s, "NUEVA_FECHA_PROPUESTA", "A0", d.id, `Planeamiento y TMS proponen ${new Date(day - 5 * HOUR).toISOString().slice(0, 10)}`, { rule: "Cambio de compromiso requiere aceptación del cliente", decision: "Comercial comunica la propuesta" });
  notify(s, d.clientId, `Tu entrega ${d.id} no podrá cumplirse en la fecha acordada (${reason.toLowerCase()}). Proponemos el ${new Date(day - 5 * HOUR).toISOString().slice(0, 10)}. Puedes aceptarla en "Mis pedidos".`);
}

// ---------------- Incidents ----------------
export function activateIncidentById(s: SieState, id: string): void {
  const inc = s.incidents.find((i) => i.id === id);
  if (!inc || inc.status !== "programada") return;
  activateIncident(s, inc);
}
export function activateIncident(s: SieState, inc: Incident): void {
  inc.status = "activa"; inc.activatedAt = s.now;
  log(s, "INCIDENCIA_ACTIVADA", "A0", inc.id, `${inc.label} · ${inc.resource}`, { next: "Identificar recursos y compromisos afectados" });
  withIncident(inc, () => {
    applyIncident(s, inc);
    orchestrate(s);
  });
  if ((inc.status as Incident["status"]) !== "resuelta") inc.status = "en_tratamiento";
  if (!inc.solution) inc.solution = "Sin compromisos afectados: las operaciones independientes continúan";
  if (!inc.respondedAt) inc.respondedAt = Date.now();
  if (!inc.justification) inc.justification = "Se eligió la alternativa factible que protege los pedidos confirmados con menor costo integral (jerarquía A0: inocuidad → facultades → compromisos → continuidad → costo).";
  log(s, "ALTERNATIVAS_EVALUADAS", "A0", inc.id, inc.alternatives.join(" · ") || "Sin alternativas requeridas", { decision: inc.solution });
  if (inc.durationH > 0) schedule(s, s.now + inc.durationH * HOUR, "INCIDENT_END", inc.id);
}
function endIncident(s: SieState, id: string): void {
  const inc = s.incidents.find((i) => i.id === id);
  if (!inc || inc.status === "resuelta") return;
  clearIncident(s, inc);
}
export { budgetCommit };
