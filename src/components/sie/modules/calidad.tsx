import { useState } from "react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { internalQuery, useInternalAct } from "../data";
import { Heading, Kpi, Section, St, Table } from "../ui";
import { useSimNow } from "../InternalShell";
import { CLIENTS, PRODUCTS } from "@/lib/sie/master";
import { fDate, fDateTime, fDuration } from "@/lib/sie/time";

export function Calidad() {
  const { data: v } = useSuspenseQuery(internalQuery);
  const act = useInternalAct();
  const now = useSimNow();
  const [qty, setQty] = useState<Record<string, string>>({});
  const [trace, setTrace] = useState("");
  const ready = v.lots.filter((l) => l.quality === "lista_decision" || l.quality === "retenido");
  const insp = v.lots.filter((l) => l.quality === "inspeccion").sort((a, b) => a.releaseDue - b.releaseDue);
  const sanitary = v.workOrders.filter((w) => w.status === "esperando_sanitaria" && w.kind === "correctivo");
  const holds = v.deliveries.filter((d) => d.hold);
  const tl = v.lots.find((l) => l.id === trace.trim());
  return (
    <div>
      <Heading icon="✓" title="Calidad e Inocuidad · QMS/LIMS" sub="Las liberaciones son decisiones del responsable, nunca del temporizador" />
      <div className="kpis">
        <Kpi k="Listos para decisión" v={v.lots.filter((l) => l.quality === "lista_decision").length} />
        <Kpi k="En inspección" v={insp.length} />
        <Kpi k="Retenidos" v={v.lots.filter((l) => l.quality === "retenido").length} />
        <Kpi k="Rechazados" v={v.kpis.calidad.rejected} />
      </div>
      {(sanitary.length > 0 || holds.length > 0) && (
        <Section title="Liberaciones sanitarias y evaluaciones térmicas">
          {sanitary.map((w) => <div className="card staff-card" key={w.id}><div className="staff-meta"><b>{w.machineId} · {w.id}</b><button className="btn sm" disabled={!w.sanitaryDue || now < w.sanitaryDue} onClick={() => act.mutate({ op: "ot_sanitary", otId: w.id })}>Registrar conformidad sanitaria ({w.sanitaryMin} min)</button></div></div>)}
          {holds.map((d) => <div className="card staff-card" key={d.id}><div className="staff-meta"><b>{d.id} · {d.hold}</b><div className="row"><button className="btn sm" onClick={() => act.mutate({ op: "thermal_decide", deliveryId: d.id, ok: true })}>Conforme</button><button className="btn danger sm" onClick={() => act.mutate({ op: "thermal_decide", deliveryId: d.id, ok: false })}>Rechazar carga</button></div></div></div>)}
        </Section>
      )}
      <Section title={`Bandeja de decisiones (${ready.length})`}>
        <Table head={["Lote", "Producto", "Cajas", "Fabricación", "Comprometido", "Estado", "Decisión"]} empty="No hay lotes esperando decisión">
          {ready.map((l) => (
            <tr key={l.id}><td>{l.id}</td><td>{PRODUCTS[l.sku].short}</td><td>{l.qty}</td><td>{fDate(l.mfg)}</td><td>{l.commits.reduce((a, c) => a + c.qty, 0)}</td><td><St v={l.quality} /></td>
              <td><div className="row">
                <input className="inline-input" style={{ width: 70 }} placeholder={String(l.qty)} aria-label="Cantidad" value={qty[l.id] ?? ""} onChange={(e) => setQty({ ...qty, [l.id]: e.target.value })} />
                <button className="btn sm" onClick={() => act.mutate({ op: "qms_decide", lotId: l.id, decision: "liberar", ...(qty[l.id] ? { qty: Number(qty[l.id]) } : {}) })}>Liberar</button>
                {l.quality !== "retenido" && <button className="btn secondary sm" onClick={() => act.mutate({ op: "qms_decide", lotId: l.id, decision: "retener" })}>Retener</button>}
                <button className="btn danger sm" onClick={() => act.mutate({ op: "qms_decide", lotId: l.id, decision: "rechazar", ...(qty[l.id] ? { qty: Number(qty[l.id]) } : {}) })}>Rechazar</button>
              </div></td></tr>
          ))}
        </Table>
        <p className="footnote">Resultados sintéticos identificados como simulados. La cantidad vacía aplica al lote completo; una cantidad menor libera o rechaza solo esa parte.</p>
      </Section>
      <Section title="Inspecciones en curso">
        <Table head={["Lote", "Producto", "Cajas", "Ubicación", "Transcurrido", "Restante", "Evaluación prevista"]}>
          {insp.slice(0, 25).map((l) => <tr key={l.id}><td>{l.id}</td><td>{PRODUCTS[l.sku].short}</td><td>{l.qty}</td><td>{l.zone}</td><td>{fDuration(now - l.mfg)}</td><td>{fDuration(l.releaseDue - now)}</td><td>{fDateTime(l.releaseDue)}</td></tr>)}
        </Table>
      </Section>
      <Section collapsed title="Trazabilidad">
        <div className="card panel">
          <div className="row"><input className="inline-input" placeholder="Código de lote, p. ej. LT-UHT-0012" value={trace} onChange={(e) => setTrace(e.target.value)} list="lots" style={{ width: 280 }} /><datalist id="lots">{v.lots.slice(0, 60).map((l) => <option key={l.id} value={l.id} />)}</datalist></div>
          {tl && (
            <div className="small" style={{ marginTop: 10, lineHeight: 1.8 }}>
              <div>Origen: <b>{tl.origin}</b> · fabricado {fDateTime(tl.mfg)} · vence {fDate(tl.expiry)} · {tl.zone}</div>
              <div>Calidad: <St v={tl.quality} /> {tl.note}</div>
              <div>Pedidos: {tl.commits.length ? tl.commits.map((c) => `${c.deliveryId} (${c.qty})`).join(", ") : "—"}</div>
              <div>Despachado en: {v.deliveries.filter((d) => d.picks.some((p) => p.lotId === tl.id)).map((d) => `${d.id} → ${CLIENTS.find((c) => c.id === d.clientId)?.name}`).join(", ") || "—"}</div>
            </div>
          )}
        </div>
      </Section>
    </div>
  );
}
