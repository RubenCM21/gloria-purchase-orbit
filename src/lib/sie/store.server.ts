import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import type { SieState } from "./types";
import { createInitialState } from "./seed";
import { advanceTo, simNow } from "./engine";
import { DAY } from "./time";
import { evaluateQuote } from "./commercial";

const ID = "main";
const MAX_CATCHUP = 3 * DAY;

async function load(): Promise<{ s: SieState; version: number; updated: number }> {
  const { data, error } = await supabaseAdmin.from("sie_states").select("data, version, updated_at").eq("id", ID).maybeSingle();
  if (error) throw new Error("No se pudo leer el estado empresarial");
  if (!data || (data.data as unknown as SieState).schema !== 6) {
    const s = createInitialState(Date.now());
    if (data) await supabaseAdmin.from("sie_states").update({ data: s as unknown as NonNullable<Json>, version: data.version + 1, updated_at: new Date().toISOString() }).eq("id", ID);
    else await supabaseAdmin.from("sie_states").insert({ id: ID, data: s as unknown as NonNullable<Json>, version: 1 });
    return load();
  }
  return { s: data.data as unknown as SieState, version: data.version, updated: new Date(data.updated_at).getTime() };
}
async function save(s: SieState, version: number): Promise<boolean> {
  const { data, error } = await supabaseAdmin.from("sie_states").update({ data: s as unknown as NonNullable<Json>, version: version + 1, updated_at: new Date().toISOString() }).eq("id", ID).eq("version", version).select("version");
  if (error) throw new Error("No se pudo guardar el estado empresarial");
  return (data?.length ?? 0) > 0;
}
function tick(s: SieState, real: number): void {
  const target = simNow(s, real);
  const t = Math.min(target, s.now + MAX_CATCHUP);
  if (t > s.now) advanceTo(s, t);
  s.clock.simAt = s.now;
  s.clock.realAt = real;
  // Time changes availability: keep open quotes current so the client always sees valid conditions.
  for (const q of s.quotes) {
    if ((q.status !== "negociacion" && q.status !== "pendiente") || !q.lines.length || !q.eval) continue;
    const fresh = evaluateQuote(s, q);
    const key = (e: typeof fresh) => JSON.stringify([e.total, e.deliveries.map((d) => [d.date, d.lines]), e.issues]);
    if (key(fresh) !== key(q.eval)) { q.eval = fresh; q.version += 1; }
  }
}
/** Read: processes pending time and persists it at most every few seconds. */
export async function readState(): Promise<SieState> {
  const { s, version, updated } = await load();
  const real = Date.now();
  tick(s, real);
  if (real - updated > 4000) await save(s, version).catch(() => false);
  return s;
}
/** Write with optimistic concurrency; the mutation is replayed on a fresh state if another write won. */
export async function mutate<T>(fn: (s: SieState, real: number) => T): Promise<{ result: T; state: SieState }> {
  for (let i = 0; i < 5; i++) {
    const { s, version } = await load();
    const real = Date.now();
    tick(s, real);
    const result = fn(s, real);
    if (await save(s, version)) return { result, state: s };
  }
  throw new Error("El sistema está ocupado; intenta de nuevo");
}
export async function replaceState(s: SieState): Promise<void> {
  const { version } = await load();
  await supabaseAdmin.from("sie_states").update({ data: s as unknown as NonNullable<Json>, version: version + 1, updated_at: new Date().toISOString() }).eq("id", ID);
}
export async function saveSnapshot(name: string): Promise<void> {
  const s = await readState();
  await supabaseAdmin.from("sie_snapshots").insert({ name: name.slice(0, 80) || "Punto de simulación", sim_time: Math.round(s.now), data: s as unknown as NonNullable<Json> });
}
export async function listSnapshots() {
  const { data } = await supabaseAdmin.from("sie_snapshots").select("id, name, sim_time, created_at").order("created_at", { ascending: false }).limit(20);
  return (data ?? []).map((d) => ({ id: d.id, name: d.name, simTime: Number(d.sim_time), created: d.created_at }));
}
export async function restoreSnapshot(id: string): Promise<boolean> {
  const { data } = await supabaseAdmin.from("sie_snapshots").select("data").eq("id", id).maybeSingle();
  if (!data) return false;
  const s = data.data as unknown as SieState;
  s.clock = { ...s.clock, running: false, simAt: s.now, realAt: Date.now() };
  s.seq += 1;
  s.events.unshift({ id: s.seq, at: s.now, real: Date.now(), type: "PUNTO_SIMULACION_RESTAURADO", origin: "Usuario", entity: id, summary: "Estado empresarial recuperado (reloj en pausa)" });
  await replaceState(s);
  return true;
}
export async function resetSystem(): Promise<void> {
  const s = createInitialState(Date.now());
  s.seq += 1;
  s.events.unshift({ id: s.seq, at: s.now, real: Date.now(), type: "SISTEMA_REINICIADO", origin: "Usuario", entity: "", summary: "Entorno académico restaurado a sus condiciones iniciales" });
  await replaceState(s);
}
