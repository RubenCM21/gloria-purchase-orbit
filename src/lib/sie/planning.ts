// A2 Planeamiento: forecast, ATP / CTP, OP generation and MRP (spec 14, 16.7).
import { CREWS, MATERIALS, PRODUCTS, SHIFTS, SHIFT_EFFECTIVE_H, SKUS, type Sku, EXTERNAL, MACHINES, LABOR } from "./master";
import type { Commit, Lot, Op, SieState } from "./types";
import { DAY, HOUR, at, dayStart, weekday } from "./time";
import { log, nextId, schedule, budgetCommit, budgetAvailable } from "./core";
import { round2 } from "./format";
import { transferPlan } from "./logistics";

export const YIELD = 0.99;
export const shiftCap = (sku: Sku) => PRODUCTS[sku].rate * SHIFT_EFFECTIVE_H;

export function forecast(s: SieState, sku: Sku, day: number): number {
  const wd = weekday(day);
  const hist = s.demandHistory[sku].slice(-28);
  const same = hist.filter((h) => weekday(h.day) === wd);
  const base = PRODUCTS[sku].dailyDemand;
  if (!same.length) return base;
  // Weekday-seasonal moving average, smoothed toward the overall mean.
  const avgSame = same.reduce((a, h) => a + h.qty, 0) / same.length;
  const avgAll = hist.reduce((a, h) => a + h.qty, 0) / hist.length;
  return Math.round(0.7 * avgSame + 0.3 * avgAll);
}
export function wape(s: SieState, sku: Sku): number | null {
  const h = s.demandHistory[sku].filter((x) => x.forecast != null);
  const real = h.reduce((a, x) => a + x.qty, 0);
  if (h.length < 3 || real === 0) return null;
  return (h.reduce((a, x) => a + Math.abs(x.qty - (x.forecast ?? 0)), 0) / real) * 100;
}

export const committedQty = (c: Commit[]) => c.reduce((a, x) => a + x.qty, 0);
export const lotFree = (l: Lot) => Math.max(0, l.qty - committedQty(l.commits));
export const opFree = (o: Op) => Math.max(0, o.expectedGood - committedQty(o.commits) - o.protectedQty);

export function crewAvailable(s: SieState, crew: string, t: number): number {
  const base = CREWS.find((c) => c.id === crew)?.perShift ?? 0;
  const out = s.crewsOut.filter((c) => c.crew === crew && c.until > t).reduce((a, c) => a + c.qty, 0);
  return base - out;
}
export function lineMachinesUp(s: SieState, sku: Sku): { ok: boolean; down: string[] } {
  const down = PRODUCTS[sku].machines.filter((m) => s.machines.find((x) => x.id === m)?.status !== "operativa");
  return { ok: down.length === 0, down };
}
export function lineBusy(s: SieState, sku: Sku, day: number, shift: 0 | 1): boolean {
  return s.ops.some((o) => o.sku === sku && o.day === day && o.shift === shift && o.status !== "cancelada");
}

export function createOp(s: SieState, sku: Sku, day: number, shift: 0 | 1, qty: number, origin: Op["origin"], reason: string): Op {
  const p = PRODUCTS[sku];
  const q = Math.max(p.minLot, Math.min(shiftCap(sku), sku === "PRD-002" ? Math.ceil(qty / 30) * 30 : Math.ceil(qty)));
  const start = productionStart(s, sku, q, at(day, SHIFTS[shift]), shift);
  const dur = (q / p.rate) * HOUR;
  const op: Op = {
    id: nextId(s, "OP"), sku, qty: q, expectedGood: Math.floor(q * YIELD), produced: 0, status: "planificada",
    day, shift, start, end: start + dur, runFrom: null, remainingH: q / p.rate, commits: [], protectedQty: 0,
    lotId: null, reason, token: 1, stdCost: round2(q * p.stdCost), realCost: 0, origin, scrap: 0,
  };
  s.ops.push(op);
  schedule(s, start, "OP_START", op.id, op.token);
  log(s, "OP_GENERADA", "A2", op.id, `${p.short}: ${q} cajas, ${shift === 0 ? "turno base" : "turno adicional"}`, { rule: reason, next: "Programar recursos y MRP" });
  return op;
}

/** Inventory position used by replenishment: physical non-blocked stock + pending OP output, net of commitments. */
function position(s: SieState, sku: Sku): number {
  const lots = s.lots.filter((l) => l.sku === sku && lifeOk(l, s.now + 2 * DAY) && (l.quality === "liberado" || l.quality === "inspeccion" || l.quality === "lista_decision"));
  const stock = lots.reduce((a, l) => a + lotFree(l), 0);
  const ops = s.ops.filter((o) => o.sku === sku && !["terminada", "cancelada"].includes(o.status)).reduce((a, o) => a + opFree(o), 0);
  return stock + ops;
}

/** Find a full production slot, respecting staff, planned maintenance and technical/sanitary recovery. */
export function productionStart(s: SieState, sku: Sku, qty: number, earliest: number, shift: 0 | 1, except?: string): number {
  const p = PRODUCTS[sku];
  const duration = qty / p.rate * HOUR;
  let t = earliest;
  for (let attempt = 0; attempt < 100; attempt++) {
    const day = dayStart(t);
    t = Math.max(t, at(day, SHIFTS[shift]));
    if (t + duration > at(day, SHIFTS[shift] + SHIFT_EFFECTIVE_H)) { t = at(day + DAY, SHIFTS[shift]); continue; }
    if (crewAvailable(s, sku, t) < p.crew || (shift === 1 && budgetAvailable(s, "PRO") < duration / HOUR * LABOR.extraHour * p.crew)) { t = at(day + DAY, SHIFTS[shift]); continue; }
    let blockedUntil = t;
    for (const mid of p.machines) {
      const m = s.machines.find((x) => x.id === mid);
      const mm = MACHINES.find((x) => x.id === mid);
      if (!m || !mm) continue;
      if (m.status !== "operativa") blockedUntil = Math.max(blockedUntil, m.availableAgain && m.availableAgain > t ? m.availableAgain + 90 / 60 * HOUR : s.now + DAY);
      const pmEnd = m.nextPm + mm.pmHours * HOUR + 0.5 * HOUR;
      if (m.nextPm < t + duration && pmEnd > t) blockedUntil = Math.max(blockedUntil, pmEnd);
    }
    for (const o of s.ops) if (o.id !== except && o.sku === sku && !["cancelada", "terminada"].includes(o.status) && o.start < t + duration && o.end > t) blockedUntil = Math.max(blockedUntil, o.end);
    if (blockedUntil === t) return t;
    t = blockedUntil;
  }
  return t;
}

/** Allocate material receipts chronologically before advertising OP completion dates. */
export function refreshCalendars(s: SieState): void {
  const available = new Map(MATERIALS.filter((m) => m.id !== "MAT-LECHE").map((m) => [m.id, s.materials.find((x) => x.id === m.id)?.qty ?? 0]));
  const receipts = s.purchases.filter((p) => ["emitida", "en_inspeccion"].includes(p.status)).map((p) => ({ ...p, used: false })).sort((a, b) => a.eta - b.eta);
  const ops = s.ops.filter((o) => ["planificada", "esperando", "interrumpida"].includes(o.status)).sort((a, b) => a.start - b.start);
  for (const o of ops) {
    let earliest = Math.max(o.start, s.now);
    if (o.realCost === 0) for (const m of MATERIALS.filter((x) => x.id !== "MAT-LECHE")) {
      const need = (m.per[o.sku] ?? 0) * o.qty;
      let free = available.get(m.id) ?? 0;
      for (const receipt of receipts) if (!receipt.used && receipt.materialId === m.id && free < need) {
        free += receipt.qty; receipt.used = true;
        earliest = Math.max(earliest, receipt.eta + 2 * HOUR);
      }
      available.set(m.id, free - need);
    }
    const start = productionStart(s, o.sku, o.qty - o.produced, earliest, o.shift, o.id);
    const end = start + o.remainingH * HOUR;
    if (start !== o.start || end !== o.end) {
      o.start = start; o.end = end; o.day = dayStart(start); o.token += 1;
      s.agenda = s.agenda.filter((a) => !(a.ref === o.id && a.type === "OP_START"));
      schedule(s, start, "OP_START", o.id, o.token);
    }
  }
}

/** Forecast is a planning signal, never a sale or a physical stock movement. */
export function planDay(s: SieState, day: number): void {
  for (const sku of SKUS) {
    const p = PRODUCTS[sku];
    const boost = s.demandBoost[sku];
    const target = Math.max(p.safety, Math.ceil(p.target * (boost && boost.until > s.now ? boost.factor : 1)));
    const need = target - position(s, sku);
    if (need < p.minLot) continue;
    for (const shift of [0, 1] as const) {
      const d = day + DAY;
      const start = at(d, SHIFTS[shift]);
      if (lineBusy(s, sku, d, shift) || crewAvailable(s, sku, start) < p.crew) continue;
      if (shift === 1 && budgetAvailable(s, "PRO") < p.minLot * p.stdCost) continue;
      createOp(s, sku, d, shift, Math.min(shiftCap(sku), need), "plan", `Necesidad neta: objetivo ${target} − suministro libre ${position(s, sku)}`);
      break;
    }
  }
  runMrp(s);
  refreshCalendars(s);
}

/** Only buy for actual scheduled OP needs; statistical demand does not trigger daily purchases. */
export function runMrp(s: SieState): void {
  for (const m of MATERIALS) {
    if (m.id === "MAT-LECHE") continue;
    const stock = s.materials.find((x) => x.id === m.id);
    if (!stock) continue;
    const open = s.purchases.filter((p) => p.materialId === m.id && ["emitida", "esperando_decision", "recibida", "en_inspeccion"].includes(p.status)).reduce((a, p) => a + p.qty, 0);
    const ops = s.ops.filter((o) => ["planificada", "liberada", "esperando", "interrumpida"].includes(o.status) && o.realCost === 0 && (m.per[o.sku] ?? 0) > 0);
    const req = ops.reduce((a, o) => a + o.qty * (m.per[o.sku] ?? 0), 0);
    if (req <= stock.qty + stock.inInspection + open) continue;
    const deficit = req + m.safety - stock.qty - stock.inInspection - open;
    const qty = Math.ceil(deficit / m.minLot) * m.minLot;
    const firstNeed = Math.min(...ops.map((o) => o.start));
    createPurchase(s, m.id, qty, firstNeed < s.now + m.leadDays * DAY, `MRP: ${req} requeridas por OP − ${stock.qty + open} disponibles`);
  }
}
export function createPurchase(s: SieState, materialId: string, qty: number, urgent: boolean, reason: string): void {
  const m = MATERIALS.find((x) => x.id === materialId);
  if (!m) return;
  const supplierId = urgent ? "PRV-02" : "PRV-01";
  const surcharge = urgent ? 1.1 : 1;
  const lead = (urgent ? Math.max(1, m.leadDays - 1) : m.leadDays) + (s.supplierDelay[supplierId] ?? 0);
  const price = round2(m.price * surcharge);
  const total = round2(price * qty);
  const eta = at(dayStart(s.now) + lead * DAY, 8);
  const overFaculty = total > 20000;
  const overBudget = total > budgetAvailable(s, "PRO");
  const po = {
    id: nextId(s, "OC"), materialId, supplierId, qty, price, total, created: s.now, eta,
    status: overFaculty || overBudget ? ("esperando_decision" as const) : ("emitida" as const),
    reason: overFaculty ? "Supera la facultad automática de S/ 20,000 por orden" : overBudget ? "Presupuesto insuficiente" : reason,
    token: 1,
  };
  s.purchases.push(po);
  if (po.status === "emitida") {
    budgetCommit(s, "PRO", total);
    schedule(s, eta, "PO_ARRIVAL", po.id, 1);
    s.stats.autoActs += 1;
    log(s, "ORDEN_COMPRA_GENERADA", "A3", po.id, `${m.name}: ${qty.toLocaleString("es-PE")} ${m.unit} · S/ ${total.toFixed(2)}`, { rule: reason, decision: "Emitida automáticamente dentro de facultades", next: "Recepción prevista " + new Date(eta).toISOString().slice(0, 10) });
  } else {
    log(s, "PRESUPUESTO_INSUFICIENTE", "A3", po.id, `${m.name}: S/ ${total.toFixed(2)} espera decisión`, { rule: po.reason, decision: "Solicitar decisión al responsable presupuestal" });
  }
}

// ---------- ATP / CTP ----------
export interface Chunk { kind: "lote" | "op" | "ctp" | "tercero"; ref: string; sku: Sku; qty: number; availableAt: number; mfgDay: number; label: string; slot?: { day: number; shift: 0 | 1 } }

export function lifeOk(l: Lot, deliveryDay: number): boolean {
  const p = PRODUCTS[l.sku];
  return l.expiry - deliveryDay >= p.minLifePct * p.shelfDays * DAY;
}
/** Free supply for a SKU sorted by availability (FEFO among released stock). Nothing is reserved here. */
export function supply(s: SieState, sku: Sku, deliveryDay: number, opts: { ctp?: boolean; ignore?: Set<string> } = {}): Chunk[] {
  const out: Chunk[] = [];
  const released = s.lots.filter((l) => l.sku === sku && l.quality === "liberado" && lifeOk(l, deliveryDay)).sort((a, b) => a.expiry - b.expiry);
  for (const l of released) {
    const f = lotFree(l);
    const remote = l.zone === "Z-AQP" || l.zone === "Z-TRA";
    const transfer = remote ? transferPlan(s, l) : null;
    if (f > 0 && (!remote || transfer)) out.push({ kind: "lote", ref: l.id, sku, qty: f, availableAt: remote ? transfer?.arrive ?? Infinity : s.now, mfgDay: dayStart(l.mfg), label: remote ? `Traslado Arequipa ${l.id} (2 días y vehículo compatible)` : `Stock liberado ${l.id}` });
  }
  const insp = s.lots.filter((l) => l.sku === sku && (l.quality === "inspeccion" || l.quality === "lista_decision") && lifeOk(l, deliveryDay)).sort((a, b) => a.releaseDue - b.releaseDue);
  for (const l of insp) { const f = lotFree(l); if (f > 0) out.push({ kind: "lote", ref: l.id, sku, qty: f, availableAt: Math.max(l.releaseDue, s.now + 2 * HOUR), mfgDay: dayStart(l.mfg), label: `Lote en inspección ${l.id}` }); }
  const ops = s.ops.filter((o) => o.sku === sku && ["planificada", "liberada", "en_ejecucion", "esperando"].includes(o.status)).sort((a, b) => a.end - b.end);
  for (const o of ops) { const f = opFree(o); if (f > 0) out.push({ kind: "op", ref: o.id, sku, qty: f, availableAt: o.end + PRODUCTS[sku].inspectionH * HOUR, mfgDay: dayStart(o.end), label: `Producción futura ${o.id}` }); }
  out.sort((a, b) => a.availableAt - b.availableAt || a.mfgDay - b.mfgDay);
  if (opts.ctp) {
    const p = PRODUCTS[sku];
    let cur = dayStart(s.now);
    for (let i = 0; i < 21; i++, cur += DAY) {
      for (const shift of [0, 1] as const) {
        const start = productionStart(s, sku, shiftCap(sku), at(cur, SHIFTS[shift]), shift);
        if (dayStart(start) !== cur || (shift === 1 && budgetAvailable(s, "PRO") < shiftCap(sku) * p.stdCost) || start <= s.now + 2 * HOUR || lineBusy(s, sku, cur, shift) || crewAvailable(s, sku, start) < p.crew) continue;
        if (!lineMachinesUp(s, sku).ok && start < s.now + DAY) continue;
        const q = Math.floor(shiftCap(sku) * YIELD);
        const end = start + (shiftCap(sku) / p.rate) * HOUR;
        out.push({ kind: "ctp", ref: `${cur}:${shift}`, sku, qty: q, availableAt: end + p.inspectionH * HOUR, mfgDay: cur, label: `Capacidad adicional (nueva OP ${shift === 0 ? "turno base" : "turno adicional"})`, slot: { day: cur, shift } });
      }
    }
  }
  return out;
}
/** Earliest delivery day at which a chunk can be dispatched inside the client window. */
export function dayFor(s: SieState, c: Chunk, window: [number, number]): number {
  let d = dayStart(s.now);
  const cut = (day: number) => at(day, Math.max(6, window[0] - 3));
  while (cut(d) < c.availableAt || cut(d) < s.now + HOUR || (c.kind !== "lote" && d <= c.mfgDay) || (c.kind === "lote" && d <= c.mfgDay)) d += DAY;
  return d;
}
/** Picks supply for qty; returns the chunks used and the day all are available. */
export function take(s: SieState, chunks: Chunk[], qty: number, window: [number, number]): { used: Chunk[]; day: number | null; short: number } {
  const used: Chunk[] = [];
  let left = qty;
  let day = dayStart(s.now);
  for (const c of chunks) {
    if (left <= 0) break;
    const q = Math.min(left, c.qty);
    used.push({ ...c, qty: q });
    left -= q;
    day = Math.max(day, dayFor(s, c, window));
  }
  return { used, day: left > 0 ? null : day, short: Math.max(0, left) };
}
/** External capacity option (EXT-CAP), evaluated when internal supply fails. */
export function externalOption(s: SieState, sku: Sku, qty: number): { cost: number; availableAt: number; supplier: string } | null {
  const ext = EXTERNAL.find((e) => e.sku === sku);
  if (!ext || !ext.perBox || !ext.maxDay || qty > ext.maxDay) return null;
  const cost = round2(qty * ext.perBox);
  const availableAt = s.now + ext.mobH * HOUR + 8 * HOUR + PRODUCTS[sku].inspectionH * HOUR;
  return { cost, availableAt, supplier: ext.id };
}
