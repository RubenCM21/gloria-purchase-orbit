import { useSuspenseQuery } from "@tanstack/react-query";
import { internalQuery } from "../data";
import { Bar, Heading, Kpi, Section, St, Table } from "../ui";
import { CREWS, PRODUCTS, SKUS } from "@/lib/sie/master";
import { DAY, HOUR, dayStart, fDate, fDateTime, fTime } from "@/lib/sie/time";
import { forecast, lotFree } from "@/lib/sie/planning";
import { pct } from "@/lib/sie/format";
import type { SieState } from "@/lib/sie/types";

export function Planeamiento() {
  const { data: v } = useSuspenseQuery(internalQuery);
  const s = v as unknown as SieState;
  const today = dayStart(v.now);
  const future = v.ops.filter((o) => !["terminada", "cancelada"].includes(o.status)).sort((a, b) => a.start - b.start);
  const atRisk = v.deliveries.filter((d) => d.risk || d.proposal);
  return (
    <div>
      <Heading icon="▥" title="Planeamiento · A2 (IBP, MPS, MRP, ATP/CTP, PP/DS)" sub="Pronóstico estadístico, cobertura, cantidades futuras libres y OP generadas automáticamente" />
      <div className="kpis">
        {SKUS.map((k) => {
          const rel = v.lots.filter((l) => l.sku === k && l.quality === "liberado" && l.zone !== "Z-AQP" && l.zone !== "Z-TRA").reduce((a, l) => a + lotFree(l), 0);
          const insp = v.lots.filter((l) => l.sku === k && (l.quality === "inspeccion" || l.quality === "lista_decision")).reduce((a, l) => a + l.qty, 0);
          const f = forecast(s, k, today);
          const free = v.kpis.planeamiento.freeFuture.find((x) => x.sku === k)?.qty ?? 0;
          const w = v.kpis.planeamiento.wape.find((x) => x.sku === k)?.wape ?? null;
          return <Kpi key={k} k={PRODUCTS[k].name} v={`${((rel + insp) / Math.max(1, f)).toFixed(1)} días`} s={`ATP libre ${rel} · en inspección ${insp} · OP libre ${free} · pronóstico hoy ${f} · WAPE ${pct(w)}`} />;
        })}
      </div>
      <Section collapsed title="Pronóstico 7 días (cajas/día)">
        <Table head={["Producto", ...Array.from({ length: 7 }, (_, i) => fDate(today + i * DAY).slice(0, 9))]}>
          {SKUS.map((k) => <tr key={k}><td>{PRODUCTS[k].short}</td>{Array.from({ length: 7 }, (_, i) => <td key={i}>{forecast(s, k, today + i * DAY)}</td>)}</tr>)}
        </Table>
      </Section>
      <Section title={`Órdenes de producción programadas (${future.length})`}>
        <Table head={["OP", "Producto", "Programada", "Fabricada", "Comprometida", "Libre", "Fin / liberación previstos", "Estado", "Detalles"]}>
          {future.map((o) => {
            const com = o.commits.reduce((a, c) => a + c.qty, 0);
            return <tr key={o.id}><td>{o.id}</td><td>{PRODUCTS[o.sku].short}</td><td>{o.qty}</td><td>{Math.floor(o.progress)}</td><td>{com}</td><td>{Math.max(0, o.expectedGood - com - o.protectedQty)}</td><td>{fDateTime(o.end)}<br /><span className="small muted">{fDateTime(o.end + PRODUCTS[o.sku].inspectionH * HOUR)}</span></td><td><St v={o.status} /></td><td><details><summary>Ver</summary><div className="small">Inicio {fDateTime(o.start)} · {o.shift === 0 ? "Turno base" : "Turno adicional"}<br />{o.reason}<br />{o.origin}</div></details></td></tr>;
          })}
        </Table>
      </Section>
      <div className="grid2">
        <Section title="Pedidos en riesgo">
          <Table head={["Entrega", "Fecha", "Situación"]} empty="Ningún compromiso en riesgo">
            {atRisk.map((d) => <tr key={d.id}><td>{d.id}</td><td>{fDate(d.date)}</td><td className="small">{d.proposal ? `Propuesta ${fDate(d.proposal.date)} · ${d.proposal.reason}` : d.risk}</td></tr>)}
          </Table>
        </Section>
        <Section collapsed title="Trabajadores por turno">
          <Table head={["Grupo", "Disponibles", ""]}>
            {CREWS.map((c) => { const out = v.crewsOut.filter((x) => x.crew === c.id && x.until > v.now).reduce((a, x) => a + x.qty, 0); return <tr key={c.id}><td>{c.name}</td><td>{c.perShift - out}/{c.perShift}</td><td style={{ width: 120 }}><Bar value={((c.perShift - out) / c.perShift) * 100} /></td></tr>; })}
          </Table>
        </Section>
      </div>
    </div>
  );
}
