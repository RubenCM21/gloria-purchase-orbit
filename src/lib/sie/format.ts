export function soles(n: number): string {
  return "S/ " + n.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
export function num(n: number, d = 0): string {
  return n.toLocaleString("es-PE", { minimumFractionDigits: d, maximumFractionDigits: d });
}
export function pct(n: number | null, d = 1): string {
  return n == null || !Number.isFinite(n) ? "N/D" : `${num(n, d)} %`;
}
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
