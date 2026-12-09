import { useSuspenseQuery } from "@tanstack/react-query";
import { internalQuery, useInternalAct } from "../data";
import { Bar, Heading, Section, St, Table } from "../ui";
import { useSimNow } from "../InternalShell";
import { PRODUCTS, SKUS, ZONES } from "@/lib/sie/master";
import { fDate, fTime } from "@/lib/sie/time";
import { lotFree, lifeOk } from "@/lib/sie/planning";
import { soles } from "@/lib/sie/format";

export function Almacenes() {
  const { data: v } = useSuspenseQuery(internalQuery);
  const act = useInternalAct();
  const now = useSimNow();
  const prep = v.deliveries.filter((d) => d.prep === "picking" || d.prep === "cargado");
  return (
    <div>
      <Heading icon="◫" title="Almacenes e Inventarios · A4 WMS" sub="Inventario físico, apto, reservado y libre; ubicaciones y preparación" />
      <Section title="Inventario por producto (cajas)">
        <Table head={["Producto", "Físico", "En inspección", "Apto (liberado)", "Reservado", "Libre Huachipa", "Arequipa / traslado", "Bloqueado"]}>
          {SKUS.map((k) => {
            const ls = v.lots.filter((l) => l.sku === k);
            const phys = ls.filter((l) => l.quality !== "rechazado").reduce((a, l) => a + l.qty, 0);
            const insp = ls.filter((l) => l.quality === "inspeccion" || l.quality === "lista_decision").reduce((a, l) => a + l.qty, 0);
            const apt = ls.filter((l) => l.quality === "liberado" && lifeOk(l, now)).reduce((a, l) => a + l.qty, 0);
            const res = ls.filter((l) => l.quality === "liberado").reduce((a, l) => a + l.commits.reduce((b, c) => b + c.qty, 0), 0);
            const free = ls.filter((l) => l.quality === "liberado" && l.zone !== "Z-AQP" && l.zone !== "Z-TRA").reduce((a, l) => a + lotFree(l), 0);
            const blk = ls.filter((l) => l.quality === "rechazado" || l.quality === "retenido").reduce((a, l) => a + l.qty, 0);
            return <tr key={k}><td>{PRODUCTS[k].name}</td><td>{phys}</td><td>{insp}</td><td>{apt}</td><td>{res}</td><td><b>{free}</b></td><td>{ls.filter((l) => l.zone === "Z-AQP" || l.zone === "Z-TRA").reduce((a, l) => a + l.qty, 0)}</td><td>{blk}</td></tr>;
          })}
        </Table>
      </Section>
      <Section collapsed title="Ocupación por zona (pallets)">
        <div className="agent-grid">
          {ZONES.map((z) => { const used = v.lots.filter((l) => l.zone === z.id && l.qty > 0).reduce((a, l) => a + Math.ceil(l.qty / PRODUCTS[l.sku].perPallet), 0); return <div key={z.id} className="card panel" style={{ padding: 12 }}><div className="small"><b>{z.id}</b> {z.name}</div><div className="row" style={{ marginTop: 6 }}><Bar value={(used / z.cap) * 100} /><span className="small">{used}/{z.cap}</span></div></div>; })}
        </div>
      </Section>
      <Section title="Preparación (picking → packing → staging → carga)">
        <Table head={["Entrega", "Cajas", "Pallets", "Avance", "Fin de carga", "Estado"]} empty="Sin preparaciones en curso">
          {prep.map((d) => { const f = d.prep === "cargado" ? 100 : d.pickStart && d.loadEnd ? Math.min(100, Math.max(0, ((now - d.pickStart) / (d.loadEnd - d.pickStart)) * 100)) : 0; return <tr key={d.id}><td>{d.id}</td><td>{d.lines.reduce((a, l) => a + l.qty, 0)}</td><td>{d.pallets}</td><td style={{ width: 140 }}><Bar value={f} /></td><td>{fTime(d.loadEnd)}</td><td><St v={d.prep} /></td></tr>; })}
        </Table>
      </Section>
      {v.pendingAdjust.length > 0 && (
        <Section title="Ajustes de inventario fuera de tolerancia">
          <Table head={["Ajuste", "Lote", "Diferencia", "Costo", ""]}>
            {v.pendingAdjust.map((a) => <tr key={a.id}><td>{a.id}</td><td>{a.lotId}</td><td>{a.diff}</td><td>{soles(a.cost)}</td><td className="row"><button className="btn sm" onClick={() => act.mutate({ op: "adjust_decide", id: a.id, approve: true })}>Autorizar</button><button className="btn danger sm" onClick={() => act.mutate({ op: "adjust_decide", id: a.id, approve: false })}>Recontar</button></td></tr>)}
          </Table>
        </Section>
      )}
      <Section title="Lotes (FEFO)">
        <Table head={["Lote", "Producto", "Cajas", "Libre", "Vence", "Ubicación", "Calidad"]}>
          {[...v.lots].filter((l) => l.qty > 0).sort((a, b) => a.expiry - b.expiry).slice(0, 40).map((l) => <tr key={l.id}><td>{l.id}</td><td>{PRODUCTS[l.sku].short}</td><td>{l.qty}</td><td>{lotFree(l)}</td><td>{fDate(l.expiry)}</td><td>{l.zone}</td><td><St v={l.quality} /></td></tr>)}
        </Table>
      </Section>
    </div>
  );
}
