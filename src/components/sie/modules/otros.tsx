import { useMemo, useState } from "react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { internalQuery, useInternalAct } from "../data";
import { Heading, Kpi, Section, St, Table, Empty } from "../ui";
import { EventList } from "./torre";
import { INCIDENT_TYPES, ROAD_SEVERITY } from "@/lib/sie/incident-catalog";
import { BUDGET_CENTERS, CLIENTS, COMMERCIAL, CREWS, DRIVERS, EDGES, FACULTIES, MACHINES, MATERIALS, PRODUCTS, SKUS, VEHICLES, ACOPIO } from "@/lib/sie/master";
import { fDateTime, isoDay, parseLima } from "@/lib/sie/time";
import { marginMaxDiscount } from "@/lib/sie/rules";
import { num, pct, soles } from "@/lib/sie/format";
import type { InternalView } from "@/lib/sie/views";

export function BI() {
  const { data: v } = useSuspenseQuery(internalQuery);
  const k = v.kpis;
  return (
    <div>
      <Heading icon="◔" title="Inteligencia Empresarial · BI" sub="Indicadores calculados desde las transacciones; N/D cuando no hay observaciones" />
      <Section title="Comercial"><div className="kpis"><Kpi k="Ventas netas B2B" v={soles(k.comercial.sales)} /><Kpi k="Cotizaciones" v={k.comercial.quotes} /><Kpi k="Conversión" v={pct(k.comercial.conversion)} /><Kpi k="Descuento promedio" v={pct(k.comercial.avgDiscount, 2)} /></div></Section>
      <Section title="Planeamiento y producción"><div className="kpis">{k.planeamiento.wape.map((w) => <Kpi key={w.sku} k={`WAPE ${PRODUCTS[w.sku].short}`} v={pct(w.wape)} />)}<Kpi k="Rendimiento" v={pct(k.produccion.yieldPct)} /><Kpi k="OEE" v={pct(k.produccion.oee)} /><Kpi k="OP terminadas" v={k.produccion.opsDone} /></div></Section>
      <Section title="Mantenimiento, calidad y abastecimiento"><div className="kpis"><Kpi k="Disponibilidad equipos" v={pct(k.mantenimiento.availability)} /><Kpi k="MTBF" v={k.mantenimiento.mtbf == null ? "N/D" : `${num(k.mantenimiento.mtbf)} h`} /><Kpi k="MTTR" v={k.mantenimiento.mttr == null ? "N/D" : `${num(k.mantenimiento.mttr, 1)} h`} /><Kpi k="Lotes liberados" v={k.calidad.released} /><Kpi k="Lotes rechazados" v={k.calidad.rejected} /><Kpi k="Recepciones conformes" v={k.abastecimiento.received} /></div></Section>
      <Section title="Almacenes y transporte"><div className="kpis">{k.wms.free.map((w) => <Kpi key={w.sku} k={`Libre ${PRODUCTS[w.sku].short}`} v={`${num(w.qty)} cj`} />)}<Kpi k="OTIF original" v={pct(k.tms.otifOriginal)} /><Kpi k="OTIF último compromiso" v={pct(k.tms.otifLast)} /><Kpi k="Utilización vehicular" v={pct(k.tms.utilization)} /><Kpi k="Km recorridos" v={num(k.tms.km)} /></div></Section>
      <Section title="Finanzas y orquestación"><div className="kpis"><Kpi k="Resultado operativo" v={soles(k.finanzas.result)} /><Kpi k="Margen bruto" v={pct(k.finanzas.margin)} /><Kpi k="Cartera vencida" v={soles(k.finanzas.overdue)} /><Kpi k="Automatización" v={pct(k.orquestador.automation)} /><Kpi k="Eventos procesados" v={num(k.orquestador.events)} /><Kpi k="Incidencias" v={k.orquestador.incidents} /></div></Section>
    </div>
  );
}

function resources(v: InternalView, kind: string): { id: string; label: string }[] {
  switch (kind) {
    case "machine": return MACHINES.map((m) => ({ id: m.id, label: `${m.id} ${m.name}` }));
    case "milk": return v.milk.filter((b) => b.quality !== "rechazado").map((b) => ({ id: b.id, label: `${b.id} · ${b.liters} L · ${b.quality}` }));
    case "lot": return v.lots.filter((l) => l.qty > 0 && l.quality !== "rechazado").map((l) => ({ id: l.id, label: `${l.id} · ${PRODUCTS[l.sku].short} · ${l.qty} cj · ${l.quality}` }));
    case "vehicle": return VEHICLES.map((x) => ({ id: x.id, label: `${x.id} ${x.type}` }));
    case "driver": return DRIVERS.map((x) => ({ id: x.id, label: `${x.id} ${x.name}` }));
    case "crew": return CREWS.map((x) => ({ id: x.id, label: x.name }));
    case "material": return MATERIALS.filter((m) => m.id !== "MAT-LECHE").map((m) => ({ id: m.id, label: m.name }));
    case "po": return v.purchases.filter((p) => ["emitida", "en_inspeccion"].includes(p.status)).map((p) => ({ id: p.id, label: `${p.id} · ${p.materialId}` }));
    case "center": return ACOPIO.map((c) => ({ id: c.id, label: `${c.id} ${c.name}` }));
    case "edge": return EDGES.map((e) => ({ id: e.id, label: `${e.id} ${e.name}` }));
    case "budget": return BUDGET_CENTERS.map((b) => ({ id: b.id, label: b.name }));
    case "sku": return SKUS.map((s) => ({ id: s, label: PRODUCTS[s].name }));
    default: return [];
  }
}

export function Simulacion() {
  const { data: v } = useSuspenseQuery(internalQuery);
  const act = useInternalAct();
  const areas = [...new Set(INCIDENT_TYPES.map((t) => t.area))];
  const [area, setArea] = useState(areas[0] ?? "");
  const [type, setType] = useState(INCIDENT_TYPES[0]?.type ?? "");
  const t = INCIDENT_TYPES.find((x) => x.type === type);
  const [form, setForm] = useState({ resource: "", severity: "moderada", duration: "", magnitude: "", description: "", programmed: false, date: isoDay(v.now), time: "10:00" });
  const res = useMemo(() => (t ? resources(v, t.resource) : []), [t, v]);
  const submit = () => {
    if (!t) return;
    const at = form.programmed ? parseLima(form.date, form.time) : null;
    act.mutate({ op: "incident_create", type: t.type, resource: form.resource || res[0]?.id || "", ...(t.severity ? { severity: form.severity } : {}), ...(form.duration ? { durationH: Number(form.duration) } : {}), ...(form.magnitude ? { magnitude: Number(form.magnitude) } : {}), description: form.description, at });
  };
  return (
    <div>
      <Heading icon="⚡" title="Centro de Simulación de Incidencias" sub="Provoca problemas sobre recursos reales y observa cómo responden los agentes" />
      <div className="card panel">
        <div className="form-grid">
          <label className="field">Área<select value={area} onChange={(e) => { setArea(e.target.value); const f = INCIDENT_TYPES.find((x) => x.area === e.target.value); if (f) setType(f.type); setForm({ ...form, resource: "" }); }}>{areas.map((a) => <option key={a}>{a}</option>)}</select></label>
          <label className="field">Tipo de incidencia<select value={type} onChange={(e) => { setType(e.target.value); setForm({ ...form, resource: "" }); }}>{INCIDENT_TYPES.filter((x) => x.area === area).map((x) => <option key={x.type} value={x.type}>{x.label}</option>)}</select></label>
          {t && t.resource !== "none" && <label className="field wide">Recurso afectado<select value={form.resource} onChange={(e) => setForm({ ...form, resource: e.target.value })}>{res.length ? res.map((r) => <option key={r.id} value={r.id}>{r.label}</option>) : <option value="">No hay recursos disponibles</option>}</select></label>}
          {t?.severity && <label className="field">Gravedad<select value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value })}>{(t.type === "incidencia_vial" ? Object.entries(ROAD_SEVERITY).map(([k2, s]) => [k2, s.label]) : [["leve", "Leve (15–45 min)"], ["moderada", "Moderada (1–4 h)"], ["grave", "Grave (4–8 h)"], ["critica", "Crítica (más de 8 h)"]]).map(([k2, l]) => <option key={k2} value={k2}>{l}</option>)}</select></label>}
          {t?.duration !== undefined && <label className="field">Duración estimada (h)<input inputMode="decimal" placeholder={String(t.duration)} value={form.duration} onChange={(e) => setForm({ ...form, duration: e.target.value })} /></label>}
          {t?.magnitude && <label className="field">{t.magnitude.label}<input inputMode="decimal" placeholder={String(t.magnitude.def)} value={form.magnitude} onChange={(e) => setForm({ ...form, magnitude: e.target.value })} /></label>}
          <label className="field wide">Descripción<input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Opcional" /></label>
          <label className="field">Activación<select value={form.programmed ? "p" : "i"} onChange={(e) => setForm({ ...form, programmed: e.target.value === "p" })}><option value="i">Inmediata</option><option value="p">Programada</option></select></label>
          {form.programmed && <label className="field">Fecha y hora<div className="row"><input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /><input type="time" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} /></div></label>}
        </div>
        <div className="row" style={{ marginTop: 12 }}><button className="btn" onClick={submit} disabled={act.isPending || (t?.resource !== "none" && !res.length)}>Generar incidencia</button><span className="footnote">Los agentes eligen la solución; no se selecciona manualmente.</span></div>
      </div>
      <Section title={`Historial de incidencias (${v.incidents.length})`}>
        {v.incidents.length ? v.incidents.map((i) => (
          <details key={i.id} className="card staff-card inc" open={i.status !== "resuelta"}>
            <summary className="staff-meta"><b>{i.id} · {i.label} · {i.resource}</b><span className="row"><St v={i.status} /><span className="small muted">{fDateTime(i.at)}</span></span></summary>
            <div className="summary-body" style={{ padding: "10px 0 0" }}>
              <div className="kv"><span className="key">Agentes involucrados</span><span className="value">{i.agents.join(", ") || "—"}</span></div>
              <div className="kv"><span className="key">Impacto económico</span><span className="value">{soles(i.economic)}</span></div>
              <div className="kv" style={{ gridColumn: "1/-1" }}><span className="key">Impacto</span><span className="value">{i.impact.join(" · ") || "Sin compromisos afectados"}</span></div>
              <div className="kv" style={{ gridColumn: "1/-1" }}><span className="key">Alternativas evaluadas</span><span className="value">{[...new Set(i.alternatives)].join(" · ") || "—"}</span></div>
              <div className="kv" style={{ gridColumn: "1/-1" }}><span className="key">Solución seleccionada</span><span className="value">{i.solution || "—"}</span></div>
              <div className="kv" style={{ gridColumn: "1/-1" }}><span className="key">Justificación</span><span className="value">{i.justification || "—"}</span></div>
              <div className="kv"><span className="key">Activada</span><span className="value">{fDateTime(i.activatedAt)}</span></div>
              <div className="kv"><span className="key">Recuperada</span><span className="value">{fDateTime(i.resolvedAt)}</span></div>
            </div>
            {i.status !== "resuelta" && i.status !== "programada" && i.type !== "falla_maquina" && <button className="btn outline sm" onClick={() => act.mutate({ op: "incident_resolve", id: i.id })}>Marcar como resuelta</button>}
          </details>
        )) : <div className="card"><Empty>Aún no se registraron incidencias.</Empty></div>}
      </Section>
    </div>
  );
}

export function Configuracion() {
  return (
    <div>
      <Heading icon="≡" title="Configuración · Datos maestros y políticas" sub="Parámetros académicos vigentes (no son datos internos reales de Gloria)" />
      <Section title="Productos">
        <Table head={["SKU", "Producto", "Presentación", "Precio lista", "Costo estándar", "Margen mín.", "Desc. máx. por margen", "Vida útil", "Inspección"]}>
          {SKUS.map((k) => { const p = PRODUCTS[k]; return <tr key={k}><td>{k}</td><td>{p.name}</td><td>{p.pack}</td><td>{soles(p.listPrice)}</td><td>{soles(p.stdCost)}</td><td>{p.minMargin * 100} %</td><td>{(marginMaxDiscount(k) * 100).toFixed(2)} %</td><td>{p.shelfDays} d (mín. {p.minLifePct * 100} %)</td><td>{p.inspectionH >= 24 ? `${p.inspectionH / 24} días` : `${p.inspectionH} h`}</td></tr>; })}
        </Table>
      </Section>
      <Section title="Clientes">
        <Table head={["Código", "Cliente", "Línea", "Plazo", "Ventana", "Distrito"]}>{CLIENTS.map((c) => <tr key={c.id}><td>{c.id}</td><td>{c.name}</td><td>{soles(c.credit)}</td><td>{c.termDays ? `${c.termDays} días` : "Contado"}</td><td>{c.window[0]}:00–{c.window[1]}:00</td><td>{c.district}</td></tr>)}</Table>
      </Section>
      <Section collapsed title="Políticas y facultades">
        <Table head={["Política", "Valor"]}>
          {[["Descuento automático del agente", `hasta ${COMMERCIAL.autoMax * 100} %`], ["Descuento de Jefatura Comercial", `> 5 % hasta ${COMMERCIAL.chiefMax * 100} %`], ["Vigencia de cotización", `${COMMERCIAL.quoteDays} días`], ["Pago contra entrega", "Sin límite adicional al importe del pedido"], ["Compra rutinaria automática", `hasta ${soles(FACULTIES.purchase)}`], ["Tercerización de emergencia", `hasta ${soles(FACULTIES.outsourcing)}`], ["Mantenimiento correctivo", `hasta ${soles(FACULTIES.corrective)}`], ["Ajuste de inventario", `≤ ${FACULTIES.invAdjBoxes} cajas y ≤ ${soles(FACULTIES.invAdjCost)}`], ["Alertas presupuestales", "80 % y 90 %"], ["Horizonte firme / detallado", "48 h / 21 días"]].map(([a, b]) => <tr key={a}><td>{a}</td><td>{b}</td></tr>)}
        </Table>
      </Section>
    </div>
  );
}

export function Auditoria() {
  const { data: v } = useSuspenseQuery(internalQuery);
  const [q, setQ] = useState("");
  const [agent, setAgent] = useState("");
  const list = v.events.filter((e) => (!agent || e.origin === agent) && (!q || `${e.type} ${e.entity} ${e.summary}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <div>
      <Heading icon="▨" title="Historial y Auditoría" sub="Eventos con origen, regla aplicada, decisión y siguiente actividad" />
      <div className="row" style={{ marginBottom: 12 }}>
        <input className="inline-input" placeholder="Buscar evento, pedido, lote…" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 280 }} />
        <select className="inline-input" value={agent} onChange={(e) => setAgent(e.target.value)}><option value="">Todos los orígenes</option>{[...new Set(v.events.map((e) => e.origin))].map((a) => <option key={a}>{a}</option>)}</select>
        <span className="small muted">{list.length} eventos (últimos 200)</span>
      </div>
      <EventList events={list} />
    </div>
  );
}
