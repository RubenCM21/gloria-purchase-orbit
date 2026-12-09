import type { Agent, SieState, Entry } from "./types";
import { round2 } from "./format";

export function nextId(s: SieState, prefix: string): string {
  s.seq += 1;
  return `${prefix}-${String(s.seq).padStart(5, "0")}`;
}
export function log(
  s: SieState, type: string, origin: Agent, entity: string, summary: string,
  extra: { rule?: string; decision?: string; next?: string; correlation?: string } = {},
): void {
  s.seq += 1;
  s.stats.totalEvents += 1;
  s.events.unshift({ id: s.seq, at: s.now, real: Date.now(), type, origin, entity, summary, ...extra });
  if (s.events.length > 700) s.events.length = 700;
}
export function schedule(s: SieState, at: number, type: string, ref: string, token?: number): void {
  s.seq += 1;
  s.agenda.push(token === undefined ? { id: s.seq, at, type, ref } : { id: s.seq, at, type, ref, token });
}
export function unschedule(s: SieState, type: string, ref: string): void {
  s.agenda = s.agenda.filter((a) => !(a.type === type && a.ref === ref));
}
export function notify(s: SieState, clientId: string, text: string): void {
  s.seq += 1;
  s.notices.unshift({ id: s.seq, clientId, at: s.now, text, read: false });
  if (s.notices.length > 300) s.notices.length = 300;
  log(s, "CLIENTE_NOTIFICADO", "A1", clientId, text);
}
export function post(s: SieState, memo: string, lines: { account: string; debit?: number; credit?: number }[]): void {
  const e: Entry = {
    id: nextId(s, "AS"), at: s.now, memo,
    lines: lines.map((l) => ({ account: l.account, debit: round2(l.debit ?? 0), credit: round2(l.credit ?? 0) })),
  };
  s.ledger.unshift(e);
  if (s.ledger.length > 400) s.ledger.length = 400;
  for (const l of e.lines) s.balances[l.account] = round2((s.balances[l.account] ?? 0) + l.debit - l.credit);
}
export function budgetCommit(s: SieState, center: string, amount: number): void {
  const b = s.budget.find((x) => x.id === center);
  if (b) b.committed = round2(b.committed + amount);
}
export function budgetExecute(s: SieState, center: string, amount: number, fromCommit = 0): void {
  const b = s.budget.find((x) => x.id === center);
  if (!b) return;
  b.committed = round2(Math.max(0, b.committed - fromCommit));
  b.executed = round2(b.executed + amount);
  const ratio = (b.executed + b.committed) / b.amount;
  if (ratio >= 0.9) log(s, "ALERTA_PRESUPUESTAL", "A6", b.id, `${b.name}: ejecución + compromisos al ${Math.round(ratio * 100)} %`, { rule: "Alerta al 80 % y 90 %" });
  else if (ratio >= 0.8) log(s, "ALERTA_PRESUPUESTAL", "A6", b.id, `${b.name}: ejecución + compromisos al ${Math.round(ratio * 100)} %`, { rule: "Alerta al 80 % y 90 %" });
}
export function budgetAvailable(s: SieState, center: string): number {
  const b = s.budget.find((x) => x.id === center);
  return b ? round2(b.amount - b.executed - b.committed) : 0;
}
export function extraCost(s: SieState, origin: string, concept: string, amount: number, center: string, incidentId?: string): void {
  const c = { id: nextId(s, "GX"), at: s.now, origin, concept, amount: round2(amount), center, ...(incidentId ? { incidentId } : {}) };
  s.extras.push(c);
  budgetExecute(s, center, amount);
  post(s, `Gasto extraordinario: ${concept}`, [{ account: "Gastos operativos", debit: amount }, { account: "Caja y bancos", credit: amount }]);
  log(s, "GASTO_EXTRAORDINARIO_REGISTRADO", "A6", c.id, `${concept}: S/ ${amount.toFixed(2)} (${center})`);
}
export function must<T>(v: T | undefined | null, what: string): T {
  if (v === undefined || v === null) throw new Error(`No encontrado: ${what}`);
  return v;
}
