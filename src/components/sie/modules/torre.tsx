import type { ModulePath } from "@/lib/sie/types";
import { Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { internalQuery } from "../data";
import { Heading, Kpi, Section, Table, Empty } from "../ui";
import { fDateTime, fTime, fDate } from "@/lib/sie/time";
import type { InternalView } from "@/lib/sie/views";

const AGENTS: { code: string; name: string; to: ModulePath }[] = [
  { code: "A0", name: "Orquestador SIE", to: "/interno" },
  { code: "A1", name: "Comercial y CRM", to: "/interno/comercial" },
  { code: "A2", name: "Planeamiento y Producción", to: "/interno/planeamiento" },
  { code: "A3", name: "Abastecimiento y Compras", to: "/interno/abastecimiento" },
  { code: "A4", name: "Almacenes (WMS)", to: "/interno/almacenes" },
  { code: "A5", name: "Transporte (TMS)", to: "/interno/transporte" },
  { code: "A6", name: "Finanzas y Control", to: "/interno/finanzas" },
  { code: "PM", name: "Activos y Mantenimiento", to: "/interno/activos" },
  { code: "QMS", name: "Calidad", to: "/interno/calidad" },
];
const AGENDA_LABEL: Record<string, string> = { DAY_START: "Inicio de jornada y planificación", ACOPIO: "Acopio de leche", CHANNEL_DEMAND: "Demanda de canal", OP_START: "Inicio de OP", OP_END: "Fin de OP", INSPECTION_DUE: "Fin de inspección", PO_ARRIVAL: "Recepción de compra", MAT_INSPECTION: "Inspección de material", PM_START: "Mantenimiento preventivo", PM_END: "Fin de mantenimiento", REPAIR_DONE: "Fin de reparación", PICK_START: "Inicio de picking", PREP_DONE: "Fin de preparación", TRIP_DEPART: "Salida de viaje", STOP_ARRIVE: "Llegada a cliente", TRIP_RETURN: "Retorno de viaje", INCIDENT_ACTIVATE: "Incidencia programada", INCIDENT_END: "Fin de incidencia" };

export function agentStatus(v: InternalView, code: string): { tone: "" | "warn" | "err"; text: string } {
  const dec = v.decisions;
  switch (code) {
    case "A0": { const inc = v.incidents.filter((i) => i.status === "activa" || i.status === "en_tratamiento").length; return { tone: inc ? "warn" : "", text: inc ? `${inc} incidencia(s) en tratamiento` : `${v.agenda.length} actividades programadas` }; }
    case "A1": { const n = v.quotes.filter((q) => q.status === "negociacion" || q.status === "pendiente").length; return { tone: dec.some((d) => d.kind === "descuento") ? "warn" : "", text: `${n} negociación(es) · ${v.orders.filter((o) => o.erp !== "completado").length} pedido(s) activos` }; }
    case "A2": { const r = v.ops.filter((o) => o.status === "en_ejecucion").length; const w = v.ops.filter((o) => o.status === "interrumpida" || o.status === "esperando").length; return { tone: w ? "warn" : "", text: `${r} OP en ejecución${w ? ` · ${w} detenida(s)` : ""}` }; }
    case "A3": { const n = v.purchases.filter((p) => p.status === "emitida" || p.status === "en_inspeccion").length; return { tone: dec.some((d) => d.kind === "compra") ? "warn" : "", text: `${n} OC en curso` }; }
    case "A4": { const n = v.deliveries.filter((d) => d.prep === "picking").length; return { tone: "", text: n ? `${n} entrega(s) en preparación` : "Inventario actualizado" }; }
    case "A5": { const n = v.trips.filter((t) => t.status === "en_ruta").length; return { tone: v.roads.length ? "warn" : "", text: `${n} viaje(s) en ruta${v.roads.length ? ` · ${v.roads.length} incidencia(s) vial(es)` : ""}` }; }
    case "A6": return { tone: dec.some((d) => d.kind === "pago") ? "warn" : "", text: `Caja S/ ${Math.round(v.kpis.finanzas.cash).toLocaleString("es-PE")}` };
    case "PM": { const d = v.machines.filter((m) => m.status !== "operativa").length; return { tone: v.machines.some((m) => m.status === "averiada") ? "err" : d ? "warn" : "", text: d ? `${d} equipo(s) no operativos` : "Todos los equipos operativos" }; }
    case "QMS": { const n = v.lots.filter((l) => l.quality === "lista_decision").length; return { tone: n ? "warn" : "", text: `${v.lots.filter((l) => l.quality === "inspeccion").length} lotes en inspección · ${n} por decidir` }; }
    default: return { tone: "", text: "" };
  }
}

export function Torre() {
  const { data: v } = useSuspenseQuery(internalQuery);
  const agenda = [...v.agenda].sort((a, b) => a.at - b.at).slice(0, 10);
  return (
    <div>
      <Heading icon="◎" title="Torre de Control · A0 Orquestador" sub="Cómo trabajan los agentes, qué decidieron y qué espera una persona" />
      <div className="kpis">
        <Kpi k="Pedidos en ejecución" v={v.orders.filter((o) => o.erp === "confirmado" || o.erp === "en_ejecucion").length} />
        <Kpi k="OP en ejecución" v={v.ops.filter((o) => o.status === "en_ejecucion").length} s={`${v.ops.filter((o) => o.status === "planificada").length} programadas`} />
        <Kpi k="Viajes en ruta" v={v.trips.filter((t) => t.status === "en_ruta").length} />
        <Kpi k="Incidencias activas" v={v.incidents.filter((i) => i.status !== "resuelta" && i.status !== "programada").length} />
        <Kpi k="Decisiones humanas" v={v.decisions.length} s="Solo responsabilidades y evidencias" />
        <Kpi k="Automatización" v={v.kpis.orquestador.automation == null ? "N/D" : `${v.kpis.orquestador.automation.toFixed(0)} %`} />
      </div>
      <Section title="Estado de los agentes">
        <div className="agent-grid">
          {AGENTS.map((a) => { const st = agentStatus(v, a.code); return (
            <Link key={a.code} to={a.to} className="card panel" style={{ textDecoration: "none", color: "inherit", padding: 14 }}>
              <div className="row"><span className={`dot ${st.tone}`} /><span className="agent-chip">{a.code}</span><b className="small">{a.name}</b></div>
              <div className="small muted" style={{ marginTop: 6 }}>{st.text}</div>
            </Link>
          ); })}
        </div>
      </Section>
      <div className="grid2" style={{ marginTop: 6 }}>
        <Section title={`Autorizaciones y evidencias pendientes (${v.decisions.length})`}>
          <div className="card">
            {v.decisions.length ? v.decisions.slice(0, 12).map((d) => (
              <div key={d.kind + d.id} className="event" style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
                <div><b>{d.title}</b><div className="muted">{d.detail} · {d.owner}</div></div>
                <Link to={d.ref} className="btn secondary sm">Abrir</Link>
              </div>
            )) : <Empty>Nada pendiente: los agentes operan dentro de sus facultades.</Empty>}
          </div>
        </Section>
        <Section title="Próximas actividades programadas">
          <Table head={["Hora operativa", "Actividad", "Referencia"]}>
            {agenda.map((a) => <tr key={a.id}><td>{fDate(a.at)} {fTime(a.at)}</td><td>{AGENDA_LABEL[a.type] ?? a.type}</td><td>{a.ref.split(":")[0] || "—"}</td></tr>)}
          </Table>
        </Section>
      </div>
      <Section title="Bitácora en vivo">
        <EventList events={v.events.slice(0, 40)} />
      </Section>
    </div>
  );
}
export function EventList({ events }: { events: InternalView["events"] }) {
  return (
    <div className="card">
      {events.length ? events.map((e) => (
        <div key={e.id} className="event">
          <span className="muted">{fDateTime(e.at).slice(4)}</span>
          <span className="agent-chip">{e.origin}</span>
          <div>
            <b>{e.type.replace(/_/g, " ")}</b> · {e.entity && <span className="muted">{e.entity} · </span>}{e.summary}
            {(e.rule || e.decision || e.next) && <div className="muted" style={{ marginTop: 2 }}>{e.rule && <>Regla: {e.rule}. </>}{e.decision && <>Decisión: {e.decision}. </>}{e.next && <>Siguiente: {e.next}.</>}</div>}
          </div>
        </div>
      )) : <Empty>Sin eventos</Empty>}
    </div>
  );
}
