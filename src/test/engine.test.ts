import { describe, expect, it } from "vitest";
import { createInitialState } from "@/lib/sie/seed";
import { applyClientOp, activeQuote, registerPaymentInternal } from "@/lib/sie/commercial";
import { advanceTo } from "@/lib/sie/engine";
import { applyInternalOp } from "@/lib/sie/actions";
import { lotFree } from "@/lib/sie/planning";
import { DAY, HOUR } from "@/lib/sie/time";

const T0 = Date.UTC(2026, 11, 9, 15, 0); // 10:00 Lima

function freeUht(s: ReturnType<typeof createInitialState>) {
  return s.lots.filter((l) => l.sku === "PRD-001" && l.quality === "liberado").reduce((a, l) => a + lotFree(l), 0);
}

describe("SIE motor integrado", () => {
  it("inicia sin pedidos y la cotización no reserva inventario", () => {
    const s = createInitialState(T0);
    expect(s.orders.length).toBe(0);
    const before = freeUht(s);
    applyClientOp(s, "CLI-LA-001", { op: "set_line", sku: "PRD-001", qty: 200 });
    expect(freeUht(s)).toBe(before);
  });

  it("aceptación registra el pedido, reserva y llega hasta la entrega con constancia", () => {
    const s = createInitialState(T0);
    applyClientOp(s, "CLI-LA-001", { op: "set_line", sku: "PRD-001", qty: 200 });
    applyClientOp(s, "CLI-LA-001", { op: "delivery", mode: "unica" });
    applyClientOp(s, "CLI-LA-001", { op: "payment", mode: "credito" });
    const q = activeQuote(s, "CLI-LA-001");
    expect(q?.eval?.ready).toBe(true);
    const before = freeUht(s);
    const msg = applyClientOp(s, "CLI-LA-001", { op: "accept", version: q?.version ?? 0, key: "k1" });
    expect(msg).toContain("registrado");
    expect(s.orders.length).toBe(1);
    expect(freeUht(s)).toBeLessThanOrEqual(before);
    // Same key does not duplicate.
    applyClientOp(s, "CLI-LA-001", { op: "accept", version: q?.version ?? 0, key: "k1" });
    expect(s.orders.length).toBe(1);
    const d = s.deliveries[0];
    expect(d?.tripId).toBeTruthy();
    advanceTo(s, (d?.date ?? 0) + 14 * HOUR);
    const dd = s.deliveries[0];
    expect(dd?.transport).toBe("en_destino"); // GPS arrival is not a delivery
    expect(dd?.pod).toBeNull();
    applyInternalOp(s, { op: "pod", deliveryId: dd?.id ?? "", receiver: "Rosa", lines: [{ sku: "PRD-001", qty: 200 }], notes: "" }, T0);
    expect(s.deliveries[0]?.state).toBe("completa");
    expect(s.invoices.some((i) => i.kind === "venta" && i.balance > 0)).toBe(true);
  });

  it("vencido el plazo de inspección el lote espera decisión de Calidad", () => {
    const s = createInitialState(T0);
    advanceTo(s, T0 + 2 * DAY);
    expect(s.lots.some((l) => l.quality === "lista_decision")).toBe(true);
    expect(s.ops.some((o) => o.status === "terminada")).toBe(true);
  });

  it("un pago duplicado no se aplica dos veces", () => {
    const s = createInitialState(T0);
    expect(registerPaymentInternal(s, "CLI-LA-001", 100, "Yape", "OP-1")).toBe("Pago aplicado.");
    expect(registerPaymentInternal(s, "CLI-LA-001", 100, "Yape", "op-1")).toContain("duplicado");
  });

  it("Santa María sin línea no puede comprar a crédito", () => {
    const s = createInitialState(T0);
    applyClientOp(s, "CLI-SM-002", { op: "set_line", sku: "PRD-002", qty: 10 });
    applyClientOp(s, "CLI-SM-002", { op: "payment", mode: "credito" });
    expect(activeQuote(s, "CLI-SM-002")?.eval?.payOk).toBe(false);
  });

  it("una falla de máquina interrumpe la OP y conserva el avance", () => {
    const s = createInitialState(T0);
    advanceTo(s, T0 + DAY - 3.5 * HOUR); // next day 06:30
    const running = s.ops.find((o) => o.status === "en_ejecucion");
    expect(running).toBeTruthy();
    applyInternalOp(s, { op: "incident_create", type: "falla_maquina", resource: running?.sku === "PRD-002" ? "M-09" : running?.sku === "PRD-003" ? "M-14" : "M-05", severity: "grave" }, T0);
    const op = s.ops.find((o) => o.id === running?.id);
    expect(op?.status).toBe("interrumpida");
    expect(op?.produced).toBeGreaterThan(0);
  });
});
