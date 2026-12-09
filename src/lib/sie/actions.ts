// Internal portal operations: human decisions, physical evidence, clock and centralized simulation.
import { INCIDENT_TYPES } from "./incident-catalog";
import { PRODUCTS, type Severity } from "./master";
import type { Line, SieState } from "./types";
import { DAY, HOUR, MIN } from "./time";
import { budgetCommit, log, nextId, notify, post, schedule } from "./core";
import { activateIncident, advanceTo, nextEventAt, orchestrate } from "./engine";
import { clearIncident } from "./incidents";
import { decideDiscount, registerPaymentInternal, registerPod, verifyPayment } from "./commercial";
import { round2 } from "./format";

export type InternalOp =
  | { op: "clock_pause" } | { op: "clock_play" } | { op: "clock_speed"; speed: number }
  | { op: "clock_advance"; to: number } | { op: "clock_next" } | { op: "clock_reset" }
  | { op: "qms_decide"; lotId: string; decision: "liberar" | "retener" | "rechazar"; qty?: number; note?: string }
  | { op: "thermal_decide"; deliveryId: string; ok: boolean }
  | { op: "ot_accredit"; otId: string } | { op: "ot_sanitary"; otId: string } | { op: "ot_diagnosis"; otId: string; hours: number }
  | { op: "po_decide"; poId: string; approve: boolean } | { op: "adjust_decide"; id: string; approve: boolean }
  | { op: "pod"; deliveryId: string; receiver: string; lines: Line[]; notes: string; pay?: { method: string; amount: number; reference: string } }
  | { op: "payment_register"; clientId: string; amount: number; method: string; reference: string; invoiceId?: string }
  | { op: "payment_verify"; paymentId: string; ok: boolean }
  | { op: "discount_decide"; approvalId: string; decision: "aprobar" | "rechazar" | "contraoferta"; pct?: number }
  | { op: "incident_create"; type: string; resource: string; severity?: Severity | null; durationH?: number; magnitude?: number; cost?: number; description?: string; at?: number | null }
  | { op: "incident_resolve"; id: string };

export function applyInternalOp(s: SieState, o: InternalOp, realNow: number): string {
  switch (o.op) {
    case "clock_pause": s.clock = { ...s.clock, running: false, simAt: s.now, realAt: realNow }; log(s, "RELOJ_PAUSADO", "Usuario", "", "Tiempo operativo detenido"); return "ok";
    case "clock_play": s.clock = { ...s.clock, running: true, simAt: s.now, realAt: realNow }; log(s, "RELOJ_INICIADO", "Usuario", "", `Avance a ${s.clock.speed}×`); return "ok";
    case "clock_speed": { const sp = Math.max(1, Math.min(86400, Math.round(o.speed))); s.clock = { ...s.clock, speed: sp, simAt: s.now, realAt: realNow }; log(s, "VELOCIDAD_MODIFICADA", "Usuario", "", `${sp}×`); return "ok"; }
    case "clock_advance": {
      if (o.to <= s.now) return "No se puede retroceder el reloj dejando intactas las transacciones posteriores. Usa un punto de simulación.";
      if (o.to - s.now > 60 * DAY) return "Avanza como máximo 60 días por vez.";
      const n = advanceTo(s, o.to);
      s.clock = { ...s.clock, simAt: s.now, realAt: realNow };
      log(s, "FECHA_OPERATIVA_MODIFICADA", "Usuario", "", `Avance procesando ${n} eventos intermedios en orden cronológico`);
      return `Se procesaron ${n} eventos intermedios.`;
    }
    case "clock_next": {
      const t = nextEventAt(s);
      if (t === null) return "No hay eventos programados.";
      const n = advanceTo(s, Math.max(t, s.now + 1000), 400);
      s.clock = { ...s.clock, simAt: s.now, realAt: realNow };
      return `Avance al próximo evento (${n} procesados).`;
    }
    case "clock_reset": {
      if (s.now > realNow + 5 * MIN) return "El reloj ya tiene transacciones posteriores a la hora real: restaura un punto de simulación o reinicia el sistema.";
      advanceTo(s, realNow);
      s.clock = { ...s.clock, simAt: realNow, realAt: realNow };
      log(s, "RELOJ_REINICIADO", "Usuario", "", "Sincronizado con la hora actual de Lima");
      return "Reloj sincronizado con Lima.";
    }
    case "qms_decide": return qmsDecide(s, o.lotId, o.decision, o.qty, o.note ?? "");
    case "thermal_decide": {
      const d = s.deliveries.find((x) => x.id === o.deliveryId);
      if (!d || !d.hold) return "Sin bloqueo";
      s.stats.humanActs += 1;
      if (o.ok) { d.hold = null; d.transport = d.arrivedAt ? "en_destino" : "en_transito"; log(s, "EVALUACION_TERMICA", "QMS", d.id, "Calidad: carga conforme, se levanta el bloqueo"); return "ok"; }
      d.hold = null; d.transport = "no_realizada"; d.state = "no_realizada";
      const loss = d.lines.reduce((a, l) => a + l.qty * PRODUCTS[l.sku].stdCost, 0);
      post(s, `Rechazo por cadena de frío ${d.id}`, [{ account: "Costo de no calidad", debit: loss }, { account: "Mercadería en tránsito", credit: loss }]);
      const nd = { ...d, id: `${d.id}-R`, seq: d.seq + 20, prep: "pendiente" as const, transport: "planificado" as const, state: "pendiente" as const, tripId: null, picks: [], delivered: [], pod: null, risk: "Reposición por rechazo térmico", proposal: null, arrivedAt: null, eta: null, invoiceId: null, date: Math.max(d.date, s.now - (s.now % DAY)) };
      s.deliveries.push(nd);
      s.orders.find((x) => x.id === d.orderId)?.deliveryIds.push(nd.id);
      log(s, "LOTE_BLOQUEADO", "QMS", d.id, "Calidad rechaza la carga: reposición replanificada");
      orchestrate(s);
      return "ok";
    }
    case "ot_accredit": {
      const ot = s.workOrders.find((w) => w.id === o.otId);
      if (!ot || ot.status !== "esperando_acreditacion") return "OT no está esperando acreditación";
      const m = s.machines.find((x) => x.id === ot.machineId);
      s.stats.humanActs += 1;
      budgetCommit(s, "MAN", 0);
      log(s, "REPARACION_ACREDITADA", "PM", ot.id, `Reparación y pruebas técnicas registradas (${ot.machineId})`, { next: ot.sanitaryMin ? "Control sanitario de Calidad" : "Habilitar equipo" });
      if (ot.sanitaryMin > 0) { ot.status = "esperando_sanitaria"; ot.sanitaryDue = s.now + ot.sanitaryMin * MIN; if (m) { m.status = "esperando_sanitaria"; m.availableAgain = ot.sanitaryDue; } return "ok"; }
      return closeOt(s, ot.id);
    }
    case "ot_sanitary": {
      const ot = s.workOrders.find((w) => w.id === o.otId);
      if (!ot || ot.status !== "esperando_sanitaria") return "OT no requiere liberación sanitaria";
      if (ot.kind !== "correctivo") return "Control rutinario en curso; se registra al finalizar";
      if (!ot.sanitaryDue || s.now < ot.sanitaryDue) return "El tiempo del control sanitario aún no se ha cumplido";
      s.stats.humanActs += 1;
      log(s, "LIBERACION_SANITARIA", "QMS", ot.id, `Conformidad sanitaria posmantenimiento (${ot.sanitaryMin} min)`);
      return closeOt(s, ot.id);
    }
    case "ot_diagnosis": {
      const ot = s.workOrders.find((w) => w.id === o.otId);
      if (!ot || ot.status !== "en_ejecucion") return "OT no está en ejecución";
      ot.estEnd = s.now + Math.max(0.1, o.hours) * HOUR; ot.token += 1;
      schedule(s, ot.estEnd, "REPAIR_DONE", ot.id, ot.token);
      const m = s.machines.find((x) => x.id === ot.machineId);
      if (m) m.availableAgain = ot.estEnd;
      log(s, "DIAGNOSTICO_ACTUALIZADO", "PM", ot.id, `Nuevo tiempo estimado ${o.hours} h`, { next: "Recalcular recuperación y compromisos" });
      orchestrate(s);
      return "ok";
    }
    case "po_decide": {
      const po = s.purchases.find((p) => p.id === o.poId);
      if (!po || po.status !== "esperando_decision") return "OC no pendiente";
      s.stats.humanActs += 1;
      if (!o.approve) { po.status = "rechazada"; log(s, "COMPRA_RECHAZADA", "A6", po.id, "Responsable presupuestal rechaza; se buscará alternativa"); return "ok"; }
      po.status = "emitida"; po.token += 1; budgetCommit(s, "PRO", po.total);
      schedule(s, po.eta > s.now ? po.eta : s.now + DAY, "PO_ARRIVAL", po.id, po.token);
      log(s, "ORDEN_COMPRA_GENERADA", "A3", po.id, `Emitida con autorización: S/ ${po.total.toFixed(2)}`);
      return "ok";
    }
    case "adjust_decide": {
      const a = s.pendingAdjust.find((x) => x.id === o.id);
      if (!a) return "No pendiente";
      s.pendingAdjust = s.pendingAdjust.filter((x) => x.id !== o.id);
      s.stats.humanActs += 1;
      if (o.approve) { const l = s.lots.find((x) => x.id === a.lotId); if (l) l.qty = Math.max(0, l.qty + a.diff); post(s, `Ajuste autorizado ${a.lotId}`, [{ account: "Pérdidas de inventario", debit: a.cost }, { account: "Inventario productos terminados", credit: a.cost }]); orchestrate(s); }
      log(s, "AJUSTE_INVENTARIO", "A4", a.lotId, o.approve ? `Ajuste de ${a.diff} cajas autorizado` : "Ajuste rechazado: recontar");
      return "ok";
    }
    case "pod": return registerPod(s, o.deliveryId, o.receiver || "Receptor", o.lines, o.notes, o.pay);
    case "payment_register": s.stats.humanActs += 1; return registerPaymentInternal(s, o.clientId, o.amount, o.method, o.reference, o.invoiceId);
    case "payment_verify": return verifyPayment(s, o.paymentId, o.ok);
    case "discount_decide": return decideDiscount(s, o.approvalId, o.decision, o.pct);
    case "incident_create": return createIncident(s, o);
    case "incident_resolve": { const inc = s.incidents.find((i) => i.id === o.id); if (!inc || inc.status === "resuelta") return "No activa"; clearIncident(s, inc); return "ok"; }
    default: return "Operación no reconocida";
  }
}

function closeOt(s: SieState, otId: string): string {
  const ot = s.workOrders.find((w) => w.id === otId);
  if (!ot || ot.status === "cerrada") return "OT no encontrada o ya cerrada";
  ot.status = "cerrada";
  const m = s.machines.find((x) => x.id === ot.machineId);
  if (m) { m.status = "operativa"; m.condition = 90; m.otId = null; m.repairHours += (s.now - (m.downSince ?? s.now)) / HOUR; m.downSince = null; m.availableAgain = null; }
  post(s, `Mantenimiento correctivo ${ot.id}`, [{ account: "Gastos de mantenimiento", debit: ot.cost }, { account: "Caja y bancos", credit: ot.cost }]);
  const b = s.budget.find((x) => x.id === "MAN"); if (b) b.executed = round2(b.executed + ot.cost);
  log(s, "EQUIPO_HABILITADO", "PM", ot.machineId, "Habilitación técnica y sanitaria completas: capacidad restituida", { next: "Reprogramar OP interrumpidas" });
  for (const op of s.ops.filter((x) => x.status === "interrumpida" || (x.status === "esperando" && x.reason.startsWith("Equipos")))) { op.token += 1; schedule(s, s.now, "OP_START", op.id, op.token); }
  const inc = ot.incidentId ? s.incidents.find((i) => i.id === ot.incidentId) : undefined;
  if (inc && inc.status !== "resuelta") { inc.status = "resuelta"; inc.resolvedAt = s.now; log(s, "INCIDENCIA_RESUELTA", "A0", inc.id, "Equipo habilitado"); }
  return "ok";
}

function qmsDecide(s: SieState, lotId: string, decision: "liberar" | "retener" | "rechazar", qty: number | undefined, note: string): string {
  const l = s.lots.find((x) => x.id === lotId);
  if (!l) return "Lote no encontrado";
  if (l.quality === "liberado" || l.quality === "rechazado") return "El lote ya tiene una decisión final.";
  if (decision === "liberar" && (l.quality === "inspeccion" || s.now < l.releaseDue)) return "Resultados incompletos o plazo de inspección no cumplido: no se puede liberar.";
  s.stats.humanActs += 1;
  const p = PRODUCTS[l.sku];
  const q = Math.max(1, Math.min(l.qty, Math.round(qty ?? l.qty)));
  if (decision === "liberar") {
    if (q < l.qty) {
      s.seq += 1;
      const rest = { ...l, id: `${l.id}-${s.seq}`, qty: l.qty - q, initialQty: l.qty - q, quality: "retenido" as const, commits: [] as typeof l.commits, note: "Saldo retenido tras liberación parcial", releaseDue: s.now + DAY };
      l.qty = q;
      let excess = l.commits.reduce((a, c) => a + c.qty, 0) - q;
      while (excess > 0 && l.commits.length) { const c = l.commits[l.commits.length - 1]; if (!c) break; const r = Math.min(c.qty, excess); c.qty -= r; excess -= r; rest.commits.push({ ...c, qty: r }); if (c.qty <= 0) l.commits.pop(); }
      s.lots.push(rest);
    }
    l.quality = "liberado"; l.zone = p.cold ? "Z-FRI" : "Z-SEC"; l.note = note || "Liberado por el responsable de Calidad";
    log(s, "LOTE_LIBERADO", "QMS", l.id, `${l.qty} cajas liberadas; putaway a ${l.zone}`, { decision: "Actualizar WMS, Planeamiento y ERP", next: "Compromisos futuros pasan a reservas físicas" });
  } else if (decision === "retener") {
    l.quality = "retenido"; l.note = note || "Retención por análisis complementario"; l.releaseDue = s.now + 2 * DAY;
    log(s, "LOTE_BLOQUEADO", "QMS", l.id, `Retenido: ${l.note}`, { next: "Replanificar pedidos afectados" });
  } else {
    const loss = q * p.stdCost;
    if (q < l.qty) { l.qty -= q; s.seq += 1; s.lots.push({ ...l, id: `${l.id}-R${s.seq}`, qty: q, initialQty: q, quality: "rechazado", zone: "Z-BLO", commits: [], note: note || "No conformidad" }); }
    else { l.quality = "rechazado"; l.zone = "Z-BLO"; l.commits = []; l.note = note || "No conformidad"; }
    post(s, `No conformidad ${l.id}`, [{ account: "Costo de no calidad", debit: loss }, { account: "Inventario productos terminados", credit: loss }]);
    log(s, "LOTE_BLOQUEADO", "QMS", l.id, `${q} cajas rechazadas; no conformidad generada`, { next: "Replanificar pedidos afectados" });
  }
  orchestrate(s);
  return "ok";
}

function createIncident(s: SieState, o: Extract<InternalOp, { op: "incident_create" }>): string {
  const t = INCIDENT_TYPES.find((x) => x.type === o.type);
  if (!t) return "Tipo de incidencia no válido";
  if (t.resource !== "none" && !o.resource) return "Selecciona el recurso afectado";
  const programmed = o.at != null && o.at > s.now + MIN;
  const inc = {
    id: nextId(s, "INC"), area: t.area, type: t.type, label: t.label, resource: o.resource || "—", description: o.description ?? "",
    severity: o.severity ?? (t.severity ? ("moderada" as Severity) : null), durationH: o.durationH ?? t.duration ?? 0, magnitude: o.magnitude ?? t.magnitude?.def ?? 0, cost: o.cost ?? 0,
    activation: programmed ? ("programada" as const) : ("inmediata" as const), at: programmed && o.at ? o.at : s.now, status: "programada" as const,
    agents: [], impact: [], alternatives: [], solution: "", justification: "", activatedAt: null, respondedAt: null, resolvedAt: null, economic: 0,
  };
  s.incidents.unshift(inc);
  if (programmed) { schedule(s, inc.at, "INCIDENT_ACTIVATE", inc.id); log(s, "INCIDENCIA_PROGRAMADA", "Usuario", inc.id, `${t.label} programada`); return "Incidencia programada."; }
  activateIncident(s, inc);
  if (inc.cost > 0) { /* cost registered through sobrecosto type */ }
  void notify;
  return "Incidencia activada: los agentes están respondiendo.";
}
