import { describe, expect, it } from "vitest";
import { creditAvailable, marginMaxDiscount, priceLines, requiredAdvance, routeDiscount } from "@/lib/sie/rules";

describe("Reglas comerciales", () => {
  it("descuento máximo por margen coincide con la especificación", () => {
    expect(marginMaxDiscount("PRD-001") * 100).toBeCloseTo(11.76, 1);
    expect(marginMaxDiscount("PRD-002") * 100).toBeCloseTo(10.36, 1);
    expect(marginMaxDiscount("PRD-003") * 100).toBeCloseTo(13.58, 1);
  });
  it("hasta 5 % lo resuelve el agente, decimal exacto incluido", () => {
    expect(routeDiscount(["PRD-001"], 0.0475).route).toBe("auto");
  });
  it("más de 5 % y hasta 10 % va a Jefatura", () => {
    expect(routeDiscount(["PRD-002"], 0.08).route).toBe("jefatura");
  });
  it("más de 10 % se rechaza", () => {
    expect(routeDiscount(["PRD-003"], 0.11).route).toBe("rechazo");
  });
  it("IGV 18 % sobre precio neto", () => {
    const r = priceLines([{ sku: "PRD-001", qty: 100 }], 0.05);
    expect(r.subtotal).toBe(5700);
    expect(r.igv).toBe(1026);
    expect(r.total).toBe(6726);
  });
  it("abono requerido = importe − crédito disponible", () => {
    const av = creditAvailable(30000, 12000);
    expect(av).toBe(18000);
    expect(requiredAdvance(25000, av)).toBe(7000);
    expect(requiredAdvance(10000, av)).toBe(0);
  });
});
