// Operating time helpers. Lima is fixed at UTC-5 (no daylight saving).
export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;
const OFFSET = 5 * HOUR;

/** Start (00:00 Lima) of the day containing ms. */
export function dayStart(ms: number): number {
  return Math.floor((ms - OFFSET) / DAY) * DAY + OFFSET;
}
export function at(day: number, hour: number): number {
  return day + hour * HOUR;
}
function parts(ms: number) {
  const d = new Date(ms - OFFSET);
  return {
    y: d.getUTCFullYear(),
    mo: d.getUTCMonth() + 1,
    d: d.getUTCDate(),
    h: d.getUTCHours(),
    mi: d.getUTCMinutes(),
    s: d.getUTCSeconds(),
    wd: d.getUTCDay(),
  };
}
const p2 = (n: number) => String(n).padStart(2, "0");
const DIAS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
export function weekday(ms: number): number {
  return parts(ms).wd;
}
export function fDate(ms: number | null | undefined): string {
  if (ms == null) return "—";
  const p = parts(ms);
  return `${DIAS[p.wd] ?? ""} ${p2(p.d)}/${p2(p.mo)}/${p.y}`;
}
export function fTime(ms: number | null | undefined, seconds = false): string {
  if (ms == null) return "—";
  const p = parts(ms);
  return seconds ? `${p2(p.h)}:${p2(p.mi)}:${p2(p.s)}` : `${p2(p.h)}:${p2(p.mi)}`;
}
export function fDateTime(ms: number | null | undefined): string {
  if (ms == null) return "—";
  return `${fDate(ms)} ${fTime(ms)}`;
}
/** yyyy-mm-dd in Lima, for <input type="date">. */
export function isoDay(ms: number): string {
  const p = parts(ms);
  return `${p.y}-${p2(p.mo)}-${p2(p.d)}`;
}
/** Parses yyyy-mm-dd (+ optional HH:mm) as Lima time. */
export function parseLima(date: string, time = "00:00"): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^(\d{2}):(\d{2})$/.exec(time);
  if (!m || !t) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(t[1]), Number(t[2])) + OFFSET;
}
export function fDuration(ms: number): string {
  if (ms <= 0) return "0 min";
  const d = Math.floor(ms / DAY);
  const h = Math.floor((ms % DAY) / HOUR);
  const m = Math.round((ms % HOUR) / MIN);
  if (d > 0) return `${d} d ${h} h`;
  if (h > 0) return `${h} h ${m} min`;
  return `${m} min`;
}
