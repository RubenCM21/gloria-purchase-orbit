import { useState } from "react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { internalQuery, useInternalAct } from "../data";
import { Bar, Heading, Kpi, Section, St, Table } from "../ui";
import { EXTERNAL, MACHINES } from "@/lib/sie/master";
import { fDate, fDateTime } from "@/lib/sie/time";
import { num, pct, soles } from "@/lib/sie/format";

export function Activos() {
  const { data: v } = useSuspenseQuery(internalQuery);
  const act = useInternalAct();
  const [diag, setDiag] = useState<Record<string, string>>({});
  const ots = [...v.workOrders].filter((w) => w.status !== "cerrada" || v.now - w.estEnd < 3 * 86400000).sort((a, b) => b.start - a.start);
  return (
    <div>
      <Heading icon="🛠" title="Activos y Mantenimiento · PM/EAM" sub="Estado técnico, condición, mantenimientos y recuperación de equipos" />
      <div className="kpis">
        <Kpi k="Disponibilidad" v={pct(v.kpis.mantenimiento.availability)} />
        <Kpi k="MTBF" v={v.kpis.mantenimiento.mtbf == null ? "N/D" : `${num(v.kpis.mantenimiento.mtbf)} h`} />
        <Kpi k="MTTR" v={v.kpis.mantenimiento.mttr == null ? "N/D" : `${num(v.kpis.mantenimiento.mttr, 1)} h`} />
        <Kpi k="Fallas" v={v.kpis.mantenimiento.failures} />
      </div>
      <Section title="Órdenes de trabajo">
        <Table head={["OT", "Equipo", "Tipo", "Inicio", "Fin estimado", "Costo", "Estado", "Acción"]} empty="Sin órdenes de trabajo recientes">
          {ots.map((w) => (
            <tr key={w.id}>
              <td>{w.id}</td><td>{w.machineId}</td><td>{w.kind}{w.severity ? ` · ${w.severity}` : ""}</td><td>{fDateTime(w.start)}</td><td>{fDateTime(w.estEnd)}</td><td>{soles(w.cost)}</td><td><St v={w.status} /></td>
              <td>
                {w.status === "esperando_acreditacion" && <button className="btn sm" onClick={() => act.mutate({ op: "ot_accredit", otId: w.id })}>Acreditar reparación y pruebas</button>}
                {w.status === "esperando_sanitaria" && <span className="small muted">Espera liberación sanitaria (Calidad)</span>}
                {w.status === "en_ejecucion" && w.kind === "correctivo" && (
                  <div className="row"><input className="inline-input" style={{ width: 70 }} placeholder="horas" value={diag[w.id] ?? ""} onChange={(e) => setDiag({ ...diag, [w.id]: e.target.value })} /><button className="btn secondary sm" disabled={!diag[w.id]} onClick={() => act.mutate({ op: "ot_diagnosis", otId: w.id, hours: Number(diag[w.id]) })}>Actualizar diagnóstico</button></div>
                )}
              </td>
            </tr>
          ))}
        </Table>
      </Section>
      <Section collapsed title="Máquinas y recursos">
        <Table head={["Código", "Equipo", "Capacidad", "Estado", "Condición", "Horas", "Próximo preventivo"]}>
          {v.machines.map((m) => { const mm = MACHINES.find((x) => x.id === m.id); return <tr key={m.id}><td>{m.id}</td><td>{mm?.name}</td><td>{mm?.capacity}</td><td><St v={m.status} /></td><td style={{ width: 130 }}><div className="row"><Bar value={m.condition} /><span className="small">{Math.round(m.condition)}</span></div></td><td>{num(m.hours)}</td><td>{fDate(m.nextPm)}</td></tr>; })}
        </Table>
      </Section>
      <Section collapsed title="Recursos de respaldo">
        <Table head={["Proveedor", "Cobertura", "Movilización", "Tarifa"]}>
          {EXTERNAL.map((e) => <tr key={e.id}><td>{e.id}</td><td>{e.cover}</td><td>{e.mobH} h</td><td>{e.rate}</td></tr>)}
        </Table>
      </Section>
    </div>
  );
}
