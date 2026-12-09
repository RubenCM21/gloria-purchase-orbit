// Applies simulated incidents to real resources (spec 40, 48). Every incident changes enterprise state.
import { MATERIALS, PRODUCTS, REPAIR_H, SANITARY_MIN, FACULTIES, type Sku } from "./master";
import type { Incident, SieState } from "./types";
import { HOUR } from "./time";
import { extraCost, log, nextId, schedule, notify, post } from "./core";
import { interruptOps } from "./engine";
import { reroute } from "./logistics";
import { ROAD_SEVERITY } from "./incident-catalog";
import { round2 } from "./format";
import { createPurchase } from "./planning";

export function applyIncident(s: SieState, inc: Incident): void {
  const add = (...a: Incident["agents"]) => { for (const x of a) if (!inc.agents.includes(x)) inc.agents.push(x); };
  add("A0");
  switch (inc.type) {
    case "falla_maquina": {
      const m = s.machines.find((x) => x.id === inc.resource);
      if (!m) return;
      const sev = inc.severity ?? "moderada";
      const hours = inc.durationH > 0 ? inc.durationH : REPAIR_H[sev];
      inc.durationH = 0;
      m.status = "averiada"; m.failures += 1; m.downSince = s.now; m.condition = Math.min(m.condition, 40);
      const cost = round2(hours * 35 * 2 + (sev === "grave" || sev === "critica" ? 1200 : 300));
      const ot = { id: nextId(s, "OT"), machineId: m.id, kind: "correctivo" as const, severity: sev, start: s.now, estEnd: s.now + hours * HOUR, status: "en_ejecucion" as const, cost, incidentId: inc.id, sanitaryMin: SANITARY_MIN[sev], note: inc.description || "Falla registrada", token: 1 };
      s.workOrders.push(ot); m.otId = ot.id; m.availableAgain = ot.estEnd;
      schedule(s, ot.estEnd, "REPAIR_DONE", ot.id, 1);
      add("PM", "A2");
      log(s, "FALLA_MAQUINA_DETECTADA", "PM", m.id, `Falla ${sev}: capacidad bloqueada, OT ${ot.id}, recuperación estimada ${hours} h`, { next: "Replanificar OP afectadas" });
      inc.impact.push(`${m.id} fuera de servicio ~${hours} h`);
      interruptOps(s, m.id);
      if (cost > FACULTIES.corrective) inc.alternatives.push(`Reparación S/ ${cost} supera facultad automática de S/ 5,000: requiere decisión`);
      inc.alternatives.push("Stock alternativo", "Reprogramación en turno adicional", "Recurso externo EXT-TEC-01");
      inc.economic += cost;
      return;
    }
    case "anomalia_condicion": {
      const m = s.machines.find((x) => x.id === inc.resource);
      if (!m) return;
      m.condition = Math.max(0, Math.min(100, inc.magnitude));
      add("PM");
      log(s, "ALERTA_CONDICION", "PM", m.id, `Índice de condición ${m.condition}`);
      if (m.condition < 60) { inc.solution = "Mantenimiento por condición programado esta noche (22:00)"; schedule(s, s.now + HOUR, "PM_START", m.id); }
      return;
    }
    case "ausencia_trabajadores": {
      s.crewsOut.push({ crew: inc.resource, qty: inc.magnitude, until: s.now + inc.durationH * HOUR, incidentId: inc.id });
      add("A2");
      inc.impact.push(`${inc.magnitude} trabajadores ausentes en ${inc.resource} por ${inc.durationH} h`);
      inc.alternatives.push("Redistribuir personal habilitado", "Turno adicional");
      log(s, "FALTA_PERSONAL", "A2", inc.resource, `${inc.magnitude} trabajadores no disponibles; asignaciones incompatibles bloqueadas`);
      return;
    }
    case "reduccion_rendimiento": {
      const sku = inc.resource as Sku;
      for (const o of s.ops.filter((x) => x.sku === sku && ["planificada", "liberada", "en_ejecucion", "esperando", "interrumpida"].includes(x.status))) {
        o.expectedGood = Math.floor(o.qty * 0.99 * (1 - inc.magnitude / 100));
        let excess = o.commits.reduce((a, c) => a + c.qty, 0) - o.expectedGood;
        while (excess > 0 && o.commits.length) { const c = o.commits[o.commits.length - 1]; if (!c) break; const q = Math.min(c.qty, excess); c.qty -= q; excess -= q; if (c.qty <= 0) o.commits.pop(); }
      }
      add("A2");
      inc.impact.push(`Rendimiento de ${PRODUCTS[sku]?.short ?? sku} −${inc.magnitude} %`);
      log(s, "RENDIMIENTO_REDUCIDO", "A2", sku, `Producción conforme prevista reducida ${inc.magnitude} %`);
      return;
    }
    case "incremento_demanda": {
      s.demandBoost[inc.resource] = { factor: 1 + inc.magnitude / 100, until: s.now + inc.durationH * HOUR };
      add("A2", "A3");
      inc.solution = "Planeamiento ajusta las OP en la siguiente corrida diaria y el MRP recalcula materiales";
      log(s, "DEMANDA_INCREMENTADA", "A2", inc.resource, `Demanda de canal +${inc.magnitude} % durante ${inc.durationH} h`);
      return;
    }
    case "falta_material": {
      const st = s.materials.find((m) => m.id === inc.resource);
      if (!st) return;
      const lost = Math.min(st.qty, inc.magnitude);
      st.qty -= lost;
      const mm = MATERIALS.find((m) => m.id === inc.resource);
      if (mm && lost > 0) post(s, `Baja de material ${inc.id}`, [{ account: "Costo de no calidad", debit: round2(lost * mm.price) }, { account: "Inventario materiales", credit: round2(lost * mm.price) }]);
      add("A3", "A2");
      inc.impact.push(`${lost} und de ${mm?.name ?? inc.resource} indisponibles`);
      inc.alternatives.push("Compras pendientes", "Proveedor alternativo (+10 %)", "Reposición urgente");
      if (mm && st.qty < mm.safety) { createPurchase(s, mm.id, Math.max(mm.minLot, Math.ceil((mm.safety - st.qty + lost) / mm.minLot) * mm.minLot), true, "Reposición urgente por incidencia"); inc.solution = "Compra urgente a proveedor alternativo"; }
      else inc.solution = "Stock remanente sobre el stock de seguridad: sin compra urgente";
      return;
    }
    case "leche_rechazada": case "leche_retenida": {
      const batch = s.milk.find((b) => b.id === inc.resource);
      if (!batch || batch.quality === "rechazado") return;
      batch.quality = inc.type === "leche_rechazada" ? "rechazado" : "retenido";
      add("QMS", "A3", "A2");
      if (batch.quality === "rechazado") post(s, `Rechazo leche ${inc.id}`, [{ account: "Costo de no calidad", debit: round2(batch.liters * 1.7) }, { account: "Inventario materiales", credit: round2(batch.liters * 1.7) }]);
      inc.impact.push(`${batch.liters} L no aptos para producción`);
      inc.solution = "Leche excluida; Abastecimiento recalcula el recojo según las OP afectadas";
      log(s, "INSPECCION_LECHE_NO_CONFORME", "QMS", batch.id, inc.label);
      return;
    }
    case "insumos_rechazados": case "insumos_retenidos": {
      const po = s.purchases.find((p) => p.id === inc.resource);
      if (!po || !["emitida", "en_inspeccion"].includes(po.status)) return;
      const st = s.materials.find((m) => m.id === po.materialId);
      if (inc.type === "insumos_rechazados") {
        if (po.status === "en_inspeccion" && st) st.inInspection -= po.qty;
        po.status = "rechazada";
        const budget = s.budget.find((b) => b.id === "PRO"); if (budget) budget.committed = Math.max(0, budget.committed - po.total);
      } else {
        if (po.status === "emitida" && st) st.inInspection += po.qty;
        po.status = "retenida";
      }
      po.token += 1;
      add("QMS", "A3", "A2");
      inc.solution = "Recepción no utilizable; MRP evalúa reposición sin contabilizar una factura no conforme";
      log(s, "INSPECCION_INSUMOS_NO_CONFORME", "QMS", po.id, inc.label);
      return;
    }
    case "proveedor_retrasado": {
      const po = s.purchases.find((p) => p.id === inc.resource);
      if (!po) return;
      po.eta += inc.magnitude * 24 * HOUR; po.token += 1;
      if (po.status === "emitida") schedule(s, po.eta, "PO_ARRIVAL", po.id, po.token);
      add("A3", "A2");
      log(s, "SUMINISTRO_RETRASADO", "A3", po.id, `Recepción retrasada ${inc.magnitude} día(s)`, { next: "Buscar alternativas y actualizar OP" });
      const st = s.materials.find((m) => m.id === po.materialId);
      const mm = MATERIALS.find((m) => m.id === po.materialId);
      if (st && mm && st.qty < mm.safety * 2) { createPurchase(s, mm.id, mm.minLot, true, "Cobertura por retraso de proveedor"); inc.solution = "Compra puente a proveedor alternativo"; }
      else inc.solution = "Cobertura de inventario suficiente durante el retraso";
      return;
    }
    case "acopio_insuficiente": {
      s.acopioCut[inc.resource] = { liters: inc.magnitude, until: s.now + inc.durationH * HOUR };
      add("A3");
      inc.solution = "El siguiente acopio redistribuye el recojo a los demás centros y al respaldo regional";
      log(s, "ACOPIO_INSUFICIENTE", "A3", inc.resource, `Centro entrega máximo ${inc.magnitude} L`);
      return;
    }
    case "lote_retenido": case "lote_rechazado": case "producto_danado": {
      const l = s.lots.find((x) => x.id === inc.resource);
      if (!l) return;
      add("QMS", "A4", "A2");
      if (inc.type === "lote_retenido") { l.quality = "retenido"; l.releaseDue = s.now + inc.durationH * HOUR; l.note = inc.description || "Retenido"; inc.durationH = 0; log(s, "LOTE_BLOQUEADO", "QMS", l.id, "Retención: pedidos afectados identificados", { next: "Replanificar" }); }
      else {
        const q = inc.type === "producto_danado" ? Math.min(l.qty, inc.magnitude) : inc.magnitude > 0 ? Math.min(l.qty, inc.magnitude) : l.qty;
        if (q >= l.qty) { l.quality = "rechazado"; l.zone = "Z-BLO"; }
        else {
          l.qty -= q;
          s.seq += 1;
          s.lots.push({ ...l, id: `${l.id}-R${s.seq}`, qty: q, initialQty: q, quality: "rechazado", zone: "Z-BLO", commits: [], note: inc.type === "producto_danado" ? "Dañado" : "Rechazo parcial" });
          let excess = l.commits.reduce((a, c) => a + c.qty, 0) - l.qty;
          while (excess > 0 && l.commits.length) { const c = l.commits[l.commits.length - 1]; if (!c) break; const r = Math.min(c.qty, excess); c.qty -= r; excess -= r; if (c.qty <= 0) l.commits.pop(); }
        }
        if (q >= l.qty && l.quality === "rechazado") l.commits = [];
        const loss = q * PRODUCTS[l.sku].stdCost;
        post(s, `Baja por no conformidad ${l.id}`, [{ account: "Costo de no calidad", debit: loss }, { account: "Inventario productos terminados", credit: loss }]);
        inc.economic += loss;
        log(s, "LOTE_BLOQUEADO", "QMS", l.id, `${q} cajas bloqueadas (${inc.type === "producto_danado" ? "daño" : "rechazo"}); no conformidad generada`, { next: "Replanificar pedidos afectados" });
      }
      inc.alternatives.push("Sustitución por otro lote", "OP con cantidad libre", "Fabricación de emergencia");
      return;
    }
    case "diferencia_inventario": {
      const l = s.lots.find((x) => x.id === inc.resource);
      if (!l) return;
      const cost = Math.abs(inc.magnitude) * PRODUCTS[l.sku].stdCost;
      add("A4");
      if (Math.abs(inc.magnitude) <= FACULTIES.invAdjBoxes && cost <= FACULTIES.invAdjCost) {
        l.qty = Math.max(0, l.qty + inc.magnitude);
        post(s, `Ajuste de inventario ${l.id}`, [{ account: inc.magnitude < 0 ? "Pérdidas de inventario" : "Inventario productos terminados", debit: cost }, { account: inc.magnitude < 0 ? "Inventario productos terminados" : "Otros ingresos", credit: cost }]);
        inc.solution = "Ajuste automático dentro de tolerancia (≤ 2 cajas y ≤ S/ 300) con evidencia de conteo";
      } else {
        s.pendingAdjust.push({ id: nextId(s, "AJ"), lotId: l.id, diff: inc.magnitude, cost, created: s.now });
        inc.solution = "Supera la tolerancia: ajuste enviado a revisión autorizada (no se modifica ficticiamente)";
      }
      log(s, "DIFERENCIA_INVENTARIO", "A4", l.id, `${inc.magnitude} cajas`);
      return;
    }
    case "falla_montacargas": {
      s.forkliftDownUntil = s.now + inc.durationH * HOUR;
      add("A4");
      inc.solution = "Reasignación de operarios: productividad de preparación al 67 % y tiempos de picking recalculados";
      log(s, "FALLA_MONTACARGAS", "A4", "MC-01", `Equipo de manipulación fuera de servicio ${inc.durationH} h`);
      return;
    }
    case "averia_vehiculo": {
      const v = s.vehicles.find((x) => x.id === inc.resource);
      if (!v) return;
      v.status = "averiado"; v.until = s.now + inc.durationH * HOUR;
      add("A5", "PM");
      const affected = s.trips.filter((t) => t.vehicleId === v.id && t.status === "planificado" && t.depart < (v.until ?? 0));
      for (const t of affected) {
        inc.impact.push(`Viaje ${t.id} sin vehículo`);
        for (const st of t.stops) { const d = s.deliveries.find((x) => x.id === st.deliveryId); if (d) d.tripId = null; }
        t.status = "cancelado";
      }
      inc.alternatives.push("Vehículo de respaldo", "Consolidación con otro viaje", "Transportista externo");
      log(s, "VEHICULO_INDISPONIBLE", "A5", v.id, `${affected.length} viaje(s) reasignados automáticamente`);
      return;
    }
    case "ausencia_conductor": {
      const d = s.drivers.find((x) => x.id === inc.resource);
      if (!d) return;
      d.available = false; d.until = s.now + inc.durationH * HOUR;
      add("A5");
      for (const t of s.trips.filter((x) => x.driverId === d.id && x.status === "planificado" && x.depart < (d.until ?? 0))) {
        const alt = s.drivers.find((x) => x.available && !s.trips.some((y) => y.driverId === x.id && y.date === t.date && y.status !== "cancelado"));
        if (alt) { t.driverId = alt.id; inc.solution = `Conductor de respaldo ${alt.id}`; }
        else { for (const st of t.stops) { const dd = s.deliveries.find((x) => x.id === st.deliveryId); if (dd) dd.tripId = null; } t.status = "cancelado"; }
      }
      log(s, "CONDUCTOR_AUSENTE", "A5", d.id, `No disponible ${inc.durationH} h`);
      return;
    }
    case "incidencia_vial": {
      const sev = ROAD_SEVERITY[inc.severity ?? "moderada"] ?? { factor: 1.8, closed: false, label: "" };
      s.roads.push({ id: inc.id, edgeId: inc.resource, factor: sev.factor, closed: sev.closed, until: s.now + inc.durationH * HOUR, label: sev.label });
      add("A5", "A1");
      log(s, "INCIDENCIA_VIAL_REGISTRADA", "A5", inc.resource, `${sev.label} por ${inc.durationH} h`, { next: "Reoptimizar rutas desde la posición actual" });
      inc.alternatives.push("Mantener ruta", "Ruta alternativa (Dijkstra con tráfico)", "Reprogramar entrega");
      for (const t of s.trips.filter((x) => x.status === "en_ruta")) {
        const r = reroute(s, t);
        inc.impact.push(`Viaje ${t.id} recalculado desde su posición actual`);
        for (const id of r.late) {
          const d = s.deliveries.find((x) => x.id === id);
          if (!d) continue;
          d.transport = "con_incidencia";
          d.proposal = { date: d.date, reason: `Llegada estimada fuera de la ventana por incidencia vial (nueva ETA ${new Date((d.eta ?? s.now) - 5 * HOUR).toISOString().slice(11, 16)})` };
          notify(s, d.clientId, `Tu entrega ${d.id} llegará fuera de la ventana acordada por una incidencia vial. Nueva ETA ${new Date((d.eta ?? s.now) - 5 * HOUR).toISOString().slice(11, 16)}. Puedes aceptarla en "Mis pedidos".`);
        }
      }
      for (const t of s.trips.filter((x) => x.status === "planificado")) {
        for (const st of t.stops) { const d = s.deliveries.find((x) => x.id === st.deliveryId); if (d) d.tripId = null; }
        t.status = "cancelado";
      }
      inc.solution = "Rutas en curso recalculadas desde la posición actual; viajes programados re-optimizados";
      return;
    }
    case "desviacion_termica": {
      const v = s.vehicles.find((x) => x.id === inc.resource);
      if (!v) return;
      v.temp = inc.magnitude;
      add("A5", "QMS");
      const trip = s.trips.find((t) => t.vehicleId === v.id && t.status === "en_ruta");
      if (trip) for (const st of trip.stops) {
        const d = s.deliveries.find((x) => x.id === st.deliveryId);
        if (d && d.lines.some((l) => PRODUCTS[l.sku].cold) && d.transport !== "entregado") {
          d.hold = `Desviación térmica ${inc.magnitude} °C: evaluación de Calidad pendiente`;
          d.transport = "con_incidencia";
          inc.impact.push(`${d.id} bloqueada preventivamente`);
        }
      }
      inc.solution = trip ? "Bloqueo preventivo de la carga refrigerada y evaluación de Calidad" : "Vehículo sin carga en ruta: se registra la alerta";
      log(s, "DESVIACION_TERMICA", "A5", v.id, `${inc.magnitude} °C fuera del rango 2–6 °C`, { next: "Evaluación de Calidad" });
      return;
    }
    case "sobrecosto": {
      extraCost(s, "Simulación", inc.description || "Sobrecosto operativo", inc.magnitude, inc.resource, inc.id);
      inc.economic += inc.magnitude;
      add("A6");
      inc.solution = "Costo registrado en la partida; rentabilidad y presupuesto actualizados sin modificar precios acordados";
      return;
    }
    case "presupuesto_insuficiente": {
      const b = s.budget.find((x) => x.id === inc.resource);
      if (!b) return;
      b.amount = Math.max(0, b.amount - inc.magnitude);
      add("A6");
      inc.solution = "Nuevos compromisos de la partida se bloquean hasta encontrar alternativa o autorización";
      log(s, "PRESUPUESTO_INSUFICIENTE", "A6", b.id, `Presupuesto reducido en S/ ${inc.magnitude}`);
      return;
    }
    case "falla_api_ia": {
      s.aiDown = true;
      add("A1");
      inc.solution = "Chat en modo guiado; motores deterministas (reglas, ATP, crédito) siguen activos";
      log(s, "SERVICIO_IA_INDISPONIBLE", "A0", "IA", "Se mantiene la operación con reglas deterministas");
      return;
    }
    default: return;
  }
}

export function clearIncident(s: SieState, inc: Incident): void {
  switch (inc.type) {
    case "incidencia_vial":
      s.roads = s.roads.filter((r) => r.id !== inc.id);
      for (const t of s.trips.filter((x) => x.status === "en_ruta")) reroute(s, t);
      break;
    case "averia_vehiculo": { const v = s.vehicles.find((x) => x.id === inc.resource); if (v) { v.status = "operativo"; v.until = null; } break; }
    case "ausencia_conductor": { const d = s.drivers.find((x) => x.id === inc.resource); if (d) { d.available = true; d.until = null; } break; }
    case "falla_api_ia": s.aiDown = false; break;
    case "falla_montacargas": s.forkliftDownUntil = 0; break;
    case "insumos_retenidos": {
      const po = s.purchases.find((p) => p.id === inc.resource);
      if (po?.status === "retenida") { po.status = "en_inspeccion"; schedule(s, s.now + 2 * HOUR, "MAT_INSPECTION", po.id); }
      break;
    }
    case "leche_retenida": { const batch = s.milk.find((b) => b.id === inc.resource); if (batch?.quality === "retenido") batch.quality = "conforme"; break; }
    default: break;
  }
  inc.status = "resuelta"; inc.resolvedAt = s.now;
  log(s, "INCIDENCIA_RESUELTA", "A0", inc.id, `${inc.label}: recursos restituidos`);
  void notify;
}
