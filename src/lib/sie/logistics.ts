// A4 WMS preparation times and A5 TMS: consolidation, routing (Dijkstra) and trip timeline.
import { CLIENTS, DRIVERS, EDGES, NODES, PRODUCTS, TRANSPORT, VEHICLES, WMS_RATES, trafficFactor } from "./master";
import type { Delivery, Leg, Line, Lot, SieState, Stop, Trip } from "./types";
import { DAY, HOUR, MIN, at, dayStart } from "./time";
import { log, nextId, schedule } from "./core";
import { round2 } from "./format";

export function loadOf(lines: Line[]): { kg: number; m3: number; pallets: number; boxes: number; cold: boolean } {
  let kg = 0, m3 = 0, pallets = 0, boxes = 0, cold = false;
  for (const l of lines) {
    const p = PRODUCTS[l.sku];
    const pal = Math.ceil(l.qty / p.perPallet);
    kg += l.qty * p.kg + pal * 20; m3 += l.qty * p.m3; pallets += pal; boxes += l.qty; cold = cold || p.cold;
  }
  return { kg: Math.round(kg), m3: round2(m3), pallets, boxes, cold };
}
export const MAX_LOAD = { kg: 8000, pallets: 14, m3: 32 };

export function transferPlan(s: SieState, lot: Lot): { vehicleId: string; depart: number; arrive: number; cost: number } | null {
  const existing = s.transfers.find((t) => t.lotId === lot.id && t.status !== "recibido");
  if (existing) return existing;
  const load = loadOf([{ sku: lot.sku, qty: lot.qty }]);
  for (let day = 0; day < 21; day++) {
    const depart = Math.max(s.now + HOUR, at(dayStart(s.now) + day * DAY, 6));
    const arrive = depart + 2 * DAY;
    for (const v of VEHICLES) {
      if (load.kg > v.kg || load.m3 > v.m3 || load.pallets > v.pallets || (load.cold && !v.cold) || (!load.cold && v.cold && !v.mixed)) continue;
      const state = s.vehicles.find((x) => x.id === v.id);
      if (!state || (state.status !== "operativo" && (!state.until || state.until > depart))) continue;
      if (s.transfers.some((t) => t.vehicleId === v.id && t.status !== "recibido" && t.depart < arrive && t.arrive > depart)) continue;
      if (s.trips.some((t) => t.vehicleId === v.id && t.status !== "cancelado" && t.depart < arrive && t.returnAt > depart)) continue;
      const cost = round2(1000 * v.perKm + 16 * TRANSPORT.driverHour);
      const b = s.budget.find((x) => x.id === "TRA");
      if (!b || cost > b.amount - b.executed - b.committed) continue;
      return { vehicleId: v.id, depart, arrive, cost };
    }
  }
  return null;
}

function edgeOpen(s: SieState, edgeId: string, t: number): { open: boolean; factor: number } {
  const inc = s.roads.filter((r) => r.edgeId === edgeId && r.until > t);
  if (inc.some((r) => r.closed)) return { open: false, factor: 1 };
  return { open: true, factor: inc.reduce((a, r) => Math.max(a, r.factor), 1) };
}
/** Dijkstra over the shared network with traffic factors and closures at departure time. */
export function route(s: SieState, from: string, to: string, t: number): { legs: Leg[]; end: number; km: number } | null {
  if (from === to) return { legs: [], end: t, km: 0 };
  const dist: Record<string, number> = { [from]: 0 };
  const prev: Record<string, { node: string; edge: string } | undefined> = {};
  const done = new Set<string>();
  const hour = new Date(t - 5 * HOUR).getUTCHours();
  const tf = trafficFactor(hour);
  for (;;) {
    let u: string | null = null;
    for (const n of Object.keys(dist)) if (!done.has(n) && (u === null || (dist[n] ?? Infinity) < (dist[u] ?? Infinity))) u = n;
    if (u === null) return null;
    if (u === to) break;
    done.add(u);
    for (const e of EDGES) {
      if (e.a !== u && e.b !== u) continue;
      const v = e.a === u ? e.b : e.a;
      const st = edgeOpen(s, e.id, t);
      if (!st.open) continue;
      const w = (dist[u] ?? 0) + e.min * tf * st.factor;
      if (w < (dist[v] ?? Infinity)) { dist[v] = w; prev[v] = { node: u, edge: e.id }; }
    }
  }
  const path: { node: string; edge: string }[] = [];
  let cur = to;
  while (cur !== from) { const p = prev[cur]; if (!p) return null; path.unshift({ node: cur, edge: p.edge }); cur = p.node; }
  const legs: Leg[] = [];
  let time = t, km = 0, last = from;
  for (const step of path) {
    const e = EDGES.find((x) => x.id === step.edge);
    if (!e) return null;
    const dur = e.min * tf * edgeOpen(s, e.id, t).factor * MIN;
    legs.push({ from: last, to: step.node, edgeId: e.id, start: time, end: time + dur, km: e.km });
    time += dur; km += e.km; last = step.node;
  }
  return { legs, end: time, km };
}

function prepDuration(s: SieState, boxes: number, pallets: number, cold: boolean): number {
  const slow = s.forkliftDownUntil > s.now ? 1.5 : 1;
  const pick = boxes / ((cold ? WMS_RATES.pickCold : WMS_RATES.pickDry) * WMS_RATES.pickers);
  const pack = boxes / (WMS_RATES.pack * WMS_RATES.packStations);
  const load = pallets / WMS_RATES.loadPallets;
  return (pick + pack + load) * slow * HOUR + (WMS_RATES.dockMin + TRANSPORT.vehiclePrepMin) * MIN;
}

/** Builds a timeline for the given stops on a date. Returns null if any window or driver shift fails. */
export function buildTrip(s: SieState, date: number, deliveries: Delivery[], driverId: string, notBefore: number): { depart: number; legs: Leg[]; stops: Stop[]; returnAt: number; km: number } | null {
  const ordered = [...deliveries].sort((a, b) => a.window[0] - b.window[0]);
  const first = ordered[0];
  if (!first) return null;
  const firstNode = CLIENTS.find((c) => c.id === first.clientId)?.node ?? "ATE";
  const probe = route(s, "PLANTA", firstNode, at(date, first.window[0]) - HOUR);
  if (!probe) return null;
  const travel = probe.end - (at(date, first.window[0]) - HOUR);
  let depart = Math.max(at(date, 6), at(date, first.window[0]) - travel - TRANSPORT.marginMin * MIN, notBefore);
  const drv = DRIVERS.find((d) => d.id === driverId);
  if (drv) depart = Math.max(depart, at(date, drv.shift[0]));
  const legs: Leg[] = [];
  const stops: Stop[] = [];
  let t = depart, node = "PLANTA", km = 0;
  for (const d of ordered) {
    const target = CLIENTS.find((c) => c.id === d.clientId)?.node ?? "ATE";
    const r = route(s, node, target, t);
    if (!r) return null;
    legs.push(...r.legs); km += r.km;
    let arrive = r.end;
    if (arrive < at(date, d.window[0])) arrive = at(date, d.window[0]);
    if (arrive > at(date, d.window[1])) return null;
    const leave = arrive + (TRANSPORT.unloadBaseMin + d.pallets * TRANSPORT.unloadPerPalletMin) * MIN;
    stops.push({ deliveryId: d.id, node: target, arrive, leave, done: false });
    t = leave; node = target;
  }
  const back = route(s, node, "PLANTA", t);
  if (!back) return null;
  legs.push(...back.legs); km += back.km;
  if (drv && back.end > at(date, drv.shift[1])) return null;
  return { depart, legs, stops, returnAt: back.end, km };
}

function vehicleFree(s: SieState, vid: string, date: number, exceptTrip?: string): boolean {
  const v = s.vehicles.find((x) => x.id === vid);
  if (!v) return false;
  if (s.transfers.some((t) => t.vehicleId === vid && t.status !== "recibido" && t.depart < date + DAY && t.arrive > date)) return false;
  if (v.status !== "operativo" && (v.until === null || v.until > at(date, 6))) return false;
  return !s.trips.some((t) => t.vehicleId === vid && t.date === date && t.status !== "cancelado" && t.id !== exceptTrip);
}
function driverFree(s: SieState, did: string, date: number, exceptTrip?: string): boolean {
  const d = s.drivers.find((x) => x.id === did);
  if (!d) return false;
  if (!d.available && (d.until === null || d.until > at(date, 6))) return false;
  return !s.trips.some((t) => t.driverId === did && t.date === date && t.status !== "cancelado" && t.id !== exceptTrip);
}
function fits(vid: string, kg: number, m3: number, pallets: number, cold: boolean, hasDry: boolean): boolean {
  const v = VEHICLES.find((x) => x.id === vid);
  if (!v) return false;
  if (cold && !v.cold) return false;
  if (v.cold && hasDry && !v.mixed) return false;
  return kg <= v.kg && m3 <= v.m3 && pallets <= v.pallets;
}
const hasDryLines = (d: Delivery) => d.lines.some((l) => !PRODUCTS[l.sku].cold);

export interface TripPlan { tripId: string | null; vehicleId: string; driverId: string; depart: number; stops: Stop[]; legs: Leg[]; returnAt: number; km: number; consolidated: boolean }
/** Finds a feasible assignment: first an existing trip (consolidation), then a new trip. Read-only. */
export function findTrip(s: SieState, d: Delivery, date: number): TripPlan | null {
  for (const t of s.trips.filter((x) => x.date === date && x.status === "planificado")) {
    if (t.stops.some((st) => st.deliveryId === d.id)) continue;
    const ds = t.stops.map((st) => s.deliveries.find((x) => x.id === st.deliveryId)).filter((x): x is Delivery => !!x);
    const all = [...ds, d];
    const kg = all.reduce((a, x) => a + x.kg, 0), m3 = all.reduce((a, x) => a + x.m3, 0), pal = all.reduce((a, x) => a + x.pallets, 0);
    const cold = all.some((x) => x.lines.some((l) => PRODUCTS[l.sku].cold));
    if (!fits(t.vehicleId, kg, m3, pal, cold, all.some(hasDryLines))) continue;
    const firstPick = s.deliveries.filter((x) => ds.includes(x)).some((x) => x.prep !== "pendiente");
    if (firstPick) continue;
    const b = buildTrip(s, date, all, t.driverId, s.now + 2 * HOUR);
    if (b) return { tripId: t.id, vehicleId: t.vehicleId, driverId: t.driverId, ...b, consolidated: true };
  }
  const cold = d.lines.some((l) => PRODUCTS[l.sku].cold);
  const vehicles = [...VEHICLES].sort((a, b) => a.kg - b.kg);
  for (const v of vehicles) {
    if (!fits(v.id, d.kg, d.m3, d.pallets, cold, hasDryLines(d)) || !vehicleFree(s, v.id, date)) continue;
    for (const dr of DRIVERS) {
      if (!driverFree(s, dr.id, date)) continue;
      const b = buildTrip(s, date, [d], dr.id, s.now + 2 * HOUR);
      if (b) return { tripId: null, vehicleId: v.id, driverId: dr.id, ...b, consolidated: false };
    }
  }
  return null;
}

export function tripCost(t: { vehicleId: string; km: number; depart: number; returnAt: number; cold: boolean; legs: Leg[] }): number {
  const v = VEHICLES.find((x) => x.id === t.vehicleId);
  const hours = (t.returnAt - t.depart) / HOUR;
  const tolls = t.legs.reduce((a, l) => a + (EDGES.find((e) => e.id === l.edgeId)?.toll ?? 0), 0);
  return round2(t.km * (v?.perKm ?? 2) + hours * TRANSPORT.driverHour + (t.cold ? hours * TRANSPORT.coldHour : 0) + tolls);
}

/** Commits a trip plan (creating or updating the trip) and (re)schedules preparation and departure. */
export function applyTrip(s: SieState, d: Delivery, plan: TripPlan): Trip {
  let trip = plan.tripId ? s.trips.find((t) => t.id === plan.tripId) : undefined;
  if (!trip) {
    trip = { id: nextId(s, "VJ"), vehicleId: plan.vehicleId, driverId: plan.driverId, date: d.date, depart: 0, returnAt: 0, stops: [], legs: [], status: "planificado", token: 0, kg: 0, m3: 0, pallets: 0, km: 0, cost: 0, cold: false, note: "" };
    s.trips.push(trip);
  }
  d.tripId = trip.id;
  refreshTrip(s, trip, plan);
  log(s, plan.consolidated ? "VIAJE_CONSOLIDADO" : "VIAJE_PROGRAMADO", "A5", trip.id, `${d.id} → ${trip.vehicleId}, salida ${new Date(trip.depart - 5 * HOUR).toISOString().slice(11, 16)}`, { rule: plan.consolidated ? "Consolidar antes de usar un camión nuevo" : "Vehículo compatible de menor capacidad suficiente" });
  return trip;
}
export function refreshTrip(s: SieState, trip: Trip, plan: { depart: number; stops: Stop[]; legs: Leg[]; returnAt: number; km: number }): void {
  const ds = plan.stops.map((st) => s.deliveries.find((x) => x.id === st.deliveryId)).filter((x): x is Delivery => !!x);
  trip.depart = plan.depart; trip.stops = plan.stops; trip.legs = plan.legs; trip.returnAt = plan.returnAt; trip.km = plan.km;
  trip.kg = ds.reduce((a, x) => a + x.kg, 0); trip.m3 = round2(ds.reduce((a, x) => a + x.m3, 0)); trip.pallets = ds.reduce((a, x) => a + x.pallets, 0);
  trip.cold = ds.some((x) => x.lines.some((l) => PRODUCTS[l.sku].cold));
  trip.cost = tripCost(trip);
  trip.token += 1;
  const boxes = ds.reduce((a, x) => a + x.lines.reduce((b, l) => b + l.qty, 0), 0);
  const prep = prepDuration(s, boxes, trip.pallets, trip.cold);
  const pickStart = Math.max(trip.depart - prep, trip.date - DAY + 20 * HOUR);
  for (const d of ds) {
    d.pickStart = pickStart; d.eta = plan.stops.find((st) => st.deliveryId === d.id)?.arrive ?? null;
  }
  s.agenda = s.agenda.filter((a) => !(a.ref === trip.id && (a.type === "PICK_START" || a.type === "TRIP_DEPART")));
  schedule(s, pickStart, "PICK_START", trip.id, trip.token);
  schedule(s, trip.depart, "TRIP_DEPART", trip.id, trip.token);
}
export function prepPlan(s: SieState, trip: Trip): { pickEnd: number; packEnd: number; loadEnd: number } {
  const ds = trip.stops.map((st) => s.deliveries.find((x) => x.id === st.deliveryId)).filter((x): x is Delivery => !!x);
  const boxes = ds.reduce((a, x) => a + x.lines.reduce((b, l) => b + l.qty, 0), 0);
  const slow = s.forkliftDownUntil > s.now ? 1.5 : 1;
  const pick = (boxes / ((trip.cold ? WMS_RATES.pickCold : WMS_RATES.pickDry) * WMS_RATES.pickers)) * slow * HOUR;
  const pack = (boxes / (WMS_RATES.pack * WMS_RATES.packStations)) * slow * HOUR;
  const load = (trip.pallets / WMS_RATES.loadPallets) * slow * HOUR + WMS_RATES.dockMin * MIN;
  return { pickEnd: s.now + pick, packEnd: s.now + pick + pack, loadEnd: s.now + pick + pack + load };
}

/** Interpolated position of a trip at time t (no impossible jumps: legs are contiguous). */
export function tripPosition(trip: Trip, t: number): { x: number; y: number; node: string | null; legIndex: number } {
  const plant = NODES["PLANTA"] ?? { x: 0, y: 0 };
  if (trip.status === "planificado" || t <= trip.depart) return { x: plant.x, y: plant.y, node: "PLANTA", legIndex: -1 };
  for (let i = 0; i < trip.legs.length; i++) {
    const l = trip.legs[i];
    if (!l) continue;
    if (t >= l.start && t < l.end) {
      const a = NODES[l.from], b = NODES[l.to];
      if (!a || !b) break;
      const f = (t - l.start) / (l.end - l.start);
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, node: null, legIndex: i };
    }
    const next = trip.legs[i + 1];
    if (t >= l.end && (!next || t < next.start)) {
      const b = NODES[l.to];
      return { x: b?.x ?? 0, y: b?.y ?? 0, node: l.to, legIndex: i };
    }
  }
  return { x: plant.x, y: plant.y, node: "PLANTA", legIndex: trip.legs.length };
}

/** Recomputes the remaining route from the current position (or next safe node). */
export function reroute(s: SieState, trip: Trip): { changed: boolean; late: string[] } {
  const pos = tripPosition(trip, s.now);
  const late: string[] = [];
  let startNode = pos.node ?? "PLANTA";
  let t = s.now;
  const keep: Leg[] = [];
  for (let i = 0; i < trip.legs.length; i++) {
    const l = trip.legs[i];
    if (!l) continue;
    if (l.end <= s.now) keep.push(l);
    else if (l.start <= s.now) {
      const st = edgeOpen(s, l.edgeId, s.now);
      if (st.open) { keep.push(l); startNode = l.to; t = l.end; }
      else { keep.push({ ...l, to: l.from, end: s.now + (s.now - l.start) }); startNode = l.from; t = s.now + (s.now - l.start); }
      break;
    } else break;
  }
  const pending = trip.stops.filter((st) => st.arrive > s.now && !st.done);
  const legs = [...keep];
  let node = startNode, km = keep.reduce((a, l) => a + l.km, 0);
  for (const st of pending) {
    const r = route(s, node, st.node, t);
    if (!r) { late.push(st.deliveryId); continue; }
    legs.push(...r.legs); km += r.km;
    const d = s.deliveries.find((x) => x.id === st.deliveryId);
    st.arrive = Math.max(r.end, d ? at(d.date, d.window[0]) : r.end);
    st.leave = st.arrive + (TRANSPORT.unloadBaseMin + (d?.pallets ?? 0)) * MIN;
    if (d) { d.eta = st.arrive; if (st.arrive > at(d.date, d.window[1])) late.push(d.id); }
    t = st.leave; node = st.node;
  }
  const back = route(s, node, "PLANTA", t);
  if (back) { legs.push(...back.legs); km += back.km; trip.returnAt = back.end; }
  trip.legs = legs; trip.km = km; trip.cost = tripCost(trip); trip.token += 1;
  s.agenda = s.agenda.filter((a) => !(a.ref.startsWith(trip.id) && (a.type === "STOP_ARRIVE" || a.type === "TRIP_RETURN")));
  trip.stops.forEach((st, i) => { if (!st.done && st.arrive > s.now) schedule(s, st.arrive, "STOP_ARRIVE", `${trip.id}:${i}`, trip.token); });
  schedule(s, trip.returnAt, "TRIP_RETURN", trip.id, trip.token);
  return { changed: true, late };
}
