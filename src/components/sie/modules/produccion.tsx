import { useSuspenseQuery } from "@tanstack/react-query";
import { internalQuery } from "../data";
import { Bar, Heading, Kpi, Section, St, Table } from "../ui";
import { useSimNow } from "../InternalShell";
import { PRODUCTS } from "@/lib/sie/master";
import { fDate, fTime } from "@/lib/sie/time";
import { opProgress } from "@/lib/sie/engine";
import { pct, soles } from "@/lib/sie/format";

export function Produccion() {
  const { data: v } = useSuspenseQuery(internalQuery);
  const now = useSimNow();
  const active = v.ops.filter((o) => ["en_ejecucion", "interrumpida", "esperando"].includes(o.status));
  const done = v.ops.filter((o) => o.status === "terminada").sort((a, b) => b.end - a.end).slice(0, 12);
  return (
    <div>
      <Heading icon="⚙" title="Producción · A2 MES" sub="Avance real por OP, consumos, mermas, interrupciones y costos" />
      <div className="kpis">
        <Kpi k="En ejecución" v={v.kpis.produccion.running} />
        <Kpi k="Detenidas" v={v.ops.filter((o) => o.status === "interrumpida" || o.status === "esperando").length} />
        <Kpi k="Rendimiento" v={pct(v.kpis.produccion.yieldPct)} />
        <Kpi k="OEE" v={pct(v.kpis.produccion.oee)} />
      </div>
      <Section title="Órdenes en planta">
        <Table head={["OP", "Producto", "Avance", "Fabricado", "Término estimado", "Estado", "Detalle"]} empty="No hay OP en ejecución en este momento">
          {active.map((o) => {
            const p = opProgress(o, o.sku, now);
            return <tr key={o.id}><td>{o.id}</td><td>{PRODUCTS[o.sku].short}</td><td style={{ width: 140 }}><Bar value={(p / o.qty) * 100} /></td><td>{Math.floor(p)} / {o.qty}</td><td>{o.status === "en_ejecucion" ? fTime(o.end) : "—"}</td><td><St v={o.status} /></td><td className="small muted">{o.reason || PRODUCTS[o.sku].machines.join(" → ")}</td></tr>;
          })}
        </Table>
      </Section>
      <Section collapsed title="Terminadas recientes">
        <Table head={["OP", "Producto", "Fin", "Conformes previstas", "Merma", "Costo estándar", "Costo real", "Lote"]}>
          {done.map((o) => <tr key={o.id}><td>{o.id}</td><td>{PRODUCTS[o.sku].short}</td><td>{fDate(o.end).slice(0, 9)} {fTime(o.end)}</td><td>{o.expectedGood}</td><td>{o.scrap}</td><td>{soles(o.stdCost)}</td><td>{soles(o.realCost)}</td><td>{o.lotId}</td></tr>)}
        </Table>
      </Section>
    </div>
  );
}
