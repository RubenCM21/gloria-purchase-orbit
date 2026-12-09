// Deterministic commercial and financial rules (spec 10, 13.5, 13.6, 20.3).
import { COMMERCIAL, IGV, PRODUCTS, type Sku } from "./master";
import type { Line, PricedLine } from "./types";
import { round2 } from "./format";

/** Maximum discount allowed by the product's minimum gross margin. */
export function marginMaxDiscount(sku: Sku): number {
  const p = PRODUCTS[sku];
  return 1 - p.stdCost / (p.listPrice * (1 - p.minMargin));
}
export function netPrice(sku: Sku, discount: number): number {
  return round2(PRODUCTS[sku].listPrice * (1 - discount));
}
export function grossMargin(sku: Sku, discount: number): number {
  const n = netPrice(sku, discount);
  return n <= 0 ? -1 : (n - PRODUCTS[sku].stdCost) / n;
}
/** True when the discount keeps every line at or above its minimum margin, checked after rounding. */
export function marginAllows(skus: Sku[], discount: number): boolean {
  return skus.every((s) => grossMargin(s, discount) + 1e-9 >= PRODUCTS[s].minMargin);
}
/** Effective limit: the lowest of policy, margin and the authority's faculty. */
export function effectiveMaxDiscount(skus: Sku[], authority: "agente" | "jefatura"): number {
  const fac = authority === "agente" ? COMMERCIAL.autoMax : COMMERCIAL.chiefMax;
  const byMargin = skus.length ? Math.min(...skus.map(marginMaxDiscount)) : 1;
  return Math.max(0, Math.min(fac, COMMERCIAL.chiefMax, byMargin));
}
export type DiscountRoute = { route: "auto" | "jefatura" | "rechazo"; reason: string };
/** Routing of a requested discount (0..1, up to 2 decimals in %). */
export function routeDiscount(skus: Sku[], d: number): DiscountRoute {
  const dd = Math.round(d * 10000) / 10000;
  if (dd < 0) return { route: "rechazo", reason: "El descuento no puede ser negativo." };
  if (dd > COMMERCIAL.chiefMax + 1e-9) return { route: "rechazo", reason: "Supera el descuento máximo general del 10 %." };
  if (!marginAllows(skus, dd)) return { route: "rechazo", reason: "Incumple el margen bruto mínimo de algún producto." };
  if (dd <= COMMERCIAL.autoMax + 1e-9) return { route: "auto", reason: "Dentro de la facultad delegada del agente (hasta 5 %)." };
  return { route: "jefatura", reason: "Mayor a 5 %: requiere decisión de Jefatura Comercial." };
}
export function priceLines(lines: Line[], discount: number): { lines: PricedLine[]; subtotal: number; igv: number; total: number } {
  const priced = lines.map((l) => {
    const np = netPrice(l.sku, discount);
    return { ...l, listPrice: PRODUCTS[l.sku].listPrice, discount, netPrice: np, amount: round2(np * l.qty), margin: grossMargin(l.sku, discount) };
  });
  const subtotal = round2(priced.reduce((a, l) => a + l.amount, 0));
  const igv = round2(subtotal * IGV);
  return { lines: priced, subtotal, igv, total: round2(subtotal + igv) };
}
export function creditAvailable(line: number, exposure: number): number {
  return round2(Math.max(0, line - exposure));
}
export function requiredAdvance(total: number, available: number): number {
  return round2(Math.max(0, total - available));
}
