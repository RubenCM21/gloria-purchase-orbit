import { useSuspenseQuery } from "@tanstack/react-query";
import { internalQuery, useInternalAct } from "../data";
import { Bar, Heading, Kpi, Section, St, Table } from "../ui";
import { ACOPIO, MATERIALS, PRODUCTS, SKUS, SUPPLIERS } from "@/lib/sie/master";
import { fDate, fTime } from "@/lib/sie/time";
import { num, soles } from "@/lib/sie/format";

export function Abastecimiento() {
  const { data: v } = useSuspenseQuery(internalQuery);
  const act = useInternalAct();
  const milk = v.milk.reduce((a, b) => a + b.liters, 0);
  const pos = [...v.purchases].sort((a, b) => b.created - a.created).slice(0, 25);
  return (
    <div>
      <Heading icon="▤" title="Abastecimiento, Acopio y Compras · A3" sub="Materiales, leche cruda, proveedores y órdenes de compra automáticas" />
      <div className="kpis">
        <Kpi k="Leche cruda en planta" v={`${num(milk)} L`} s="Permanencia máxima 24 h" />
        <Kpi k="OC en curso" v={v.kpis.abastecimiento.open} />
        <Kpi k="OC esperando decisión" v={v.purchases.filter((p) => p.status === "esperando_decision").length} />
        <Kpi k="Recepciones conformes" v={v.kpis.abastecimiento.received} />
      </div>
      <Section title="Materiales">
        <Table head={["Material", "Stock", "En inspección", "Stock de seguridad", "Cobertura"]}>
          {MATERIALS.filter((m) => m.id !== "MAT-LECHE").map((m) => {
            const st = v.materials.find((x) => x.id === m.id);
            const daily = SKUS.reduce((a, k) => a + (m.per[k] ?? 0) * PRODUCTS[k].dailyDemand, 0);
            const days = st && daily ? st.qty / daily : 0;
            return <tr key={m.id}><td>{m.name}</td><td>{num(st?.qty ?? 0)} {m.unit}</td><td>{num(st?.inInspection ?? 0)}</td><td>{num(m.safety)}</td><td style={{ width: 160 }}><div className="row"><Bar value={Math.min(100, (days / 30) * 100)} /><span className="small">{days.toFixed(1)} d</span></div></td></tr>;
          })}
        </Table>
      </Section>
      <Section title="Órdenes de compra">
        <Table head={["OC", "Material", "Proveedor", "Cantidad", "Importe", "Recepción", "Estado", "Acción"]} empty="Aún no se generaron compras: el MRP las crea cuando la proyección baja del stock de seguridad">
          {pos.map((p) => (
            <tr key={p.id}><td>{p.id}</td><td>{MATERIALS.find((m) => m.id === p.materialId)?.name}</td><td>{p.supplierId}</td><td>{num(p.qty)}</td><td>{soles(p.total)}</td><td>{fDate(p.eta)}</td><td><St v={p.status} /></td>
              <td>{p.status === "esperando_decision" ? <div className="row"><span className="small muted">{p.reason}</span><button className="btn sm" onClick={() => act.mutate({ op: "po_decide", poId: p.id, approve: true })}>Autorizar</button><button className="btn danger sm" onClick={() => act.mutate({ op: "po_decide", poId: p.id, approve: false })}>Rechazar</button></div> : null}</td></tr>
          ))}
        </Table>
      </Section>
      <div className="grid2">
        <Section collapsed title="Centros de acopio">
          <Table head={["Centro", "Capacidad", "Recojo", "Restricción"]}>
            {ACOPIO.map((c) => { const cut = v.acopioCut[c.id]; return <tr key={c.id}><td>{c.id} {c.name}</td><td>{num(c.cap)} L</td><td>{String(c.hour).padStart(2, "0")}:00</td><td>{cut && cut.until > v.now ? `Máx ${num(cut.liters)} L hasta ${fTime(cut.until)}` : "—"}</td></tr>; })}
          </Table>
        </Section>
        <Section collapsed title="Proveedores homologados">
          <Table head={["Código", "Proveedor", "Familia", "Condición"]}>
            {SUPPLIERS.map((s) => <tr key={s.id}><td>{s.id}</td><td>{s.name}</td><td>{s.family}</td><td>{s.primary ? "Principal" : "Alternativo +10 %"}</td></tr>)}
          </Table>
        </Section>
      </div>
    </div>
  );
}
