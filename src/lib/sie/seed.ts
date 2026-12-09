// Initial academic enterprise state (spec 7, 11.1). No historical orders, debts or reservations.
import { BUDGET_CENTERS, DRIVERS, MACHINES, MATERIALS, PRODUCTS, SKUS, VEHICLES, type Sku } from "./master";
import type { Lot, SieState } from "./types";
import { DAY, HOUR, at, dayStart, weekday } from "./time";
import { post, schedule } from "./core";
import { createOp, runMrp, refreshCalendars } from "./planning";
import { round2 } from "./format";

const WEEK = [0.85, 1.1, 1.0, 1.0, 1.05, 1.15, 0.9];

export function createInitialState(realNow: number): SieState {
  const today = dayStart(realNow);
  const s: SieState = {
    schema: 6, seq: 0, now: realNow,
    clock: { simAt: realNow, realAt: realNow, speed: 60, running: false },
    aiDown: false, transfers: [], lots: [], ops: [], machines: [], workOrders: [], crewsOut: [], materials: [], milk: [], purchases: [],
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
  const lot = (id: string, sku: Sku, qty: number, age: number, quality: Lot["quality"], zone: string): Lot => {
    const p = PRODUCTS[sku];
    const mfg = at(today - age * DAY, 13);
    return { id, sku, qty, initialQty: qty, mfg, expiry: mfg + p.shelfDays * DAY,
      quality, releaseDue: mfg + p.inspectionH * HOUR, zone, origin: "inicial", commits: [], note: "Estado inicial académico" };
  };
  s.lots.push(
    lot("LT-UHT-01", "PRD-001", 150, 22, "liberado", "Z-SEC"),
    lot("LT-UHT-02", "PRD-001", 90, 12, "liberado", "Z-SEC"),
    lot("LT-UHT-03", "PRD-001", 20, 6, "inspeccion", "Z-QMS-S"),
    lot("LT-EVA-01", "PRD-002", 320, 30, "liberado", "Z-SEC"),
    lot("LT-EVA-02", "PRD-002", 150, 20, "liberado", "Z-AQP"),
    lot("LT-FRE-01", "PRD-003", 90, 1, "liberado", "Z-FRI"),
  );
  for (const l of s.lots) if (l.quality === "inspeccion") schedule(s, l.releaseDue, "INSPECTION_DUE", l.id);
  MACHINES.forEach((m, i) => {
    const nextPm = m.id === "M-05" ? at(today + DAY, 6) : m.id === "M-09" ? at(today + 2 * DAY, 6) : at(today + (15 + i) * DAY, 22);
    s.machines.push({ id: m.id, status: "operativa", condition: 92 - (i % 5) * 3, hours: 0, nextPm, otId: null, failures: 0, repairHours: 0, downSince: null, availableAgain: null });
    schedule(s, nextPm, "PM_START", m.id);
  });
  const initialMaterials: Record<string, number> = { "MAT-ENV-UHT": 2400, "MAT-LATA": 9600, "MAT-ENV-FRE": 1800,
    "MAT-EMB-UHT": 300, "MAT-EMB-EVA": 200, "MAT-EMB-FRE": 150, "MAT-ETQ": 800 };
  for (const m of MATERIALS) s.materials.push({ id: m.id, qty: initialMaterials[m.id] ?? 0, inInspection: 0 });
  s.milk.push({ id: "LC-INI", liters: 2500, received: realNow, center: "ACO-01", quality: "conforme" });
  // Opening balance: cash + valued inventories = equity.
  const fg = s.lots.reduce((a, l) => a + l.qty * PRODUCTS[l.sku].stdCost, 0);
  const mats = s.materials.reduce((a, m) => a + m.qty * (MATERIALS.find((x) => x.id === m.id)?.price ?? 0), 0) + s.milk.reduce((a, b) => a + b.liters * 1.7, 0);
  post(s, "Asiento de apertura académico", [
    { account: "Caja y bancos", debit: 250000 }, { account: "Inventario productos terminados", debit: round2(fg) },
    { account: "Inventario materiales", debit: round2(mats) }, { account: "Patrimonio", credit: round2(250000 + fg + mats) },
  ]);
  // Agenda: daily cycles.
  const tomorrow = today + DAY;
  schedule(s, tomorrow, "DAY_START", "");
  schedule(s, realNow < at(today, 4) ? at(today, 4) : at(tomorrow, 4), "ACOPIO", "");
  for (const [id, sku, qty, offset] of [
    ["OP-001", "PRD-001", 120, 1], ["OP-002", "PRD-003", 60, 1],
    ["OP-003", "PRD-002", 120, 2], ["OP-004", "PRD-001", 150, 3],
  ] as const) {
    const op = createOp(s, sku, today + offset * DAY, 0, qty, "plan", "Programa inicial académico; sin compromisos comerciales");
    s.agenda.filter((a) => a.ref === op.id).forEach((a) => { a.ref = id; });
    op.id = id;
  }
  runMrp(s);
  refreshCalendars(s);
  return s;
}
