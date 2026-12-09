// Initial academic enterprise state (spec 7, 11.1). No historical orders, debts or reservations.
import { ACOPIO, BUDGET_CENTERS, DRIVERS, MACHINES, MATERIALS, PRODUCTS, SKUS, VEHICLES, type Sku } from "./master";
import type { Lot, SieState } from "./types";
import { DAY, HOUR, at, dayStart, weekday } from "./time";
import { post, schedule } from "./core";
import { planDay } from "./planning";
import { round2 } from "./format";

const WEEK = [0.85, 1.1, 1.0, 1.0, 1.05, 1.15, 0.9];

export function createInitialState(realNow: number): SieState {
  const today = dayStart(realNow);
  const s: SieState = {
    schema: 6, seq: 0, now: realNow,
    clock: { simAt: realNow, realAt: realNow, speed: 60, running: true },
    aiDown: false, lots: [], ops: [], machines: [], workOrders: [], crewsOut: [], materials: [], milk: [], purchases: [],
    acopioCut: {}, supplierDelay: {}, quotes: [], approvals: [], orders: [], deliveries: [], trips: [],
    vehicles: VEHICLES.map((v) => ({ id: v.id, status: "operativo", until: null, temp: v.cold ? 4 : null })),
    drivers: DRIVERS.map((d) => ({ id: d.id, available: true, until: null })),
    roads: [], forkliftDownUntil: 0, invoices: [], payments: [], payables: [], ledger: [], balances: {},
    budget: BUDGET_CENTERS.map((b) => ({ ...b, committed: 0, executed: 0 })), extras: [],
    demandHistory: { "PRD-001": [], "PRD-002": [], "PRD-003": [] },
    demandBoost: {}, incidents: [], events: [], notices: [], chats: [], agenda: [], pendingAdjust: [],
    stats: { autoActs: 0, humanActs: 0, totalEvents: 0 },
  };
  // 90 days of reproducible synthetic demand (labelled synthetic).
  SKUS.forEach((sku, k) => {
    for (let i = 90; i >= 1; i--) {
      const day = today - i * DAY;
      const v = 1 + 0.08 * Math.sin(i * 1.7 + k * 2.3) + 0.04 * Math.cos(i * 0.9 + k);
      s.demandHistory[sku].push({ day, qty: Math.round(PRODUCTS[sku].dailyDemand * (WEEK[weekday(day)] ?? 1) * v), forecast: null });
    }
  });
  const lot = (sku: Sku, qty: number, mfgDay: number, released: boolean, origin: string): Lot => {
    const p = PRODUCTS[sku];
    const mfg = at(mfgDay, 13);
    const releaseDue = mfg + p.inspectionH * HOUR;
    s.seq += 1;
    const quality = released ? "liberado" : releaseDue <= realNow ? "lista_decision" : "inspeccion";
    return {
      id: `LT-${p.short.slice(0, 3).toUpperCase()}-${String(s.seq).padStart(4, "0")}`, sku, qty, initialQty: qty, mfg,
      expiry: mfg + p.shelfDays * DAY, quality, releaseDue,
      zone: released ? (p.cold ? "Z-FRI" : "Z-SEC") : p.cold ? "Z-QMS-F" : "Z-QMS-S", origin, commits: [], note: "Estado inicial sintético",
    };
  };
  s.lots.push(lot("PRD-001", 600, today - 22 * DAY, true, "inicial"), lot("PRD-001", 600, today - 12 * DAY, true, "inicial"));
  for (let i = 7; i >= 1; i--) s.lots.push(lot("PRD-001", 600, today - i * DAY, false, "inicial"));
  s.lots.push(lot("PRD-002", 900, today - 30 * DAY, true, "inicial"), lot("PRD-002", 900, today - 20 * DAY, true, "inicial"));
  for (let i = 15; i >= 1; i--) s.lots.push(lot("PRD-002", 900, today - i * DAY, false, "inicial"));
  s.lots.push(lot("PRD-003", 300, today - DAY, true, "inicial"));
  for (const l of s.lots) if (l.quality === "inspeccion") schedule(s, l.releaseDue, "INSPECTION_DUE", l.id);

  MACHINES.forEach((m, i) => {
    s.machines.push({ id: m.id, status: "operativa", condition: 92 - (i % 5) * 3, hours: 1200 + i * 37, nextPm: today + (((i * 3) % m.pmDays) + 2) * DAY, otId: null, failures: 0, repairHours: 0, downSince: null, availableAgain: null });
  });
  // 30 days of non-perishable materials.
  for (const m of MATERIALS) {
    const daily = SKUS.reduce((a, sku) => a + (m.per[sku] ?? 0) * PRODUCTS[sku].dailyDemand, 0);
    s.materials.push({ id: m.id, qty: m.id === "MAT-LECHE" ? 0 : Math.round(daily * 30 + m.safety), inInspection: 0 });
  }
  // Raw milk received this morning (synthetic), if the plant is past its collection hour.
  const need = SKUS.reduce((a, sku) => a + PRODUCTS[sku].dailyDemand * PRODUCTS[sku].milkL, 0);
  if (realNow > at(today, 5)) {
    let left = need;
    for (const c of ACOPIO) { if (left <= 0) break; const q = Math.min(c.cap, left); left -= q; s.milk.push({ id: `LC-${c.id}-ini`, liters: q, received: at(today, 5), center: c.id }); }
  }
  // Opening balance: cash + valued inventories = equity.
  const fg = s.lots.reduce((a, l) => a + l.qty * PRODUCTS[l.sku].stdCost, 0);
  const mats = s.materials.reduce((a, m) => a + m.qty * (MATERIALS.find((x) => x.id === m.id)?.price ?? 0), 0) + s.milk.reduce((a, b) => a + b.liters * 1.7, 0);
  post(s, "Asiento de apertura académico", [
    { account: "Caja y bancos", debit: 6000000 }, { account: "Inventario productos terminados", debit: round2(fg) },
    { account: "Inventario materiales", debit: round2(mats) }, { account: "Patrimonio", credit: round2(6000000 + fg + mats) },
  ]);
  // Agenda: daily cycles.
  const tomorrow = today + DAY;
  schedule(s, tomorrow, "DAY_START", "");
  schedule(s, realNow < at(today, 4) ? at(today, 4) : at(tomorrow, 4), "ACOPIO", "");
  schedule(s, realNow < at(today, 18) ? at(today, 18) : at(tomorrow, 18), "CHANNEL_DEMAND", "");
  for (const m of s.machines) schedule(s, at(m.nextPm, 22), "PM_START", m.id);
  planDay(s, today);
  return s;
}
