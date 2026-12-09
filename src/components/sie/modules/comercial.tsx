import { useState } from "react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { internalQuery, useInternalAct } from "../data";
import { Heading, Section, St, Table, Kpi } from "../ui";
import { CLIENTS, PRODUCTS } from "@/lib/sie/master";
import { fDate } from "@/lib/sie/time";
import { soles, pct } from "@/lib/sie/format";
import { grossMargin, marginMaxDiscount } from "@/lib/sie/rules";
import { clientCredit } from "@/lib/sie/commercial";
import type { SieState } from "@/lib/sie/types";

const cname = (id: string) => CLIENTS.find((c) => c.id === id)?.name ?? id;

export function Comercial() {
  const { data: v } = useSuspenseQuery(internalQuery);
  const act = useInternalAct();
  const [counter, setCounter] = useState<Record<string, string>>({});
  const pending = v.approvals.filter((a) => a.status === "pendiente");
  const quotes = v.quotes.filter((q) => (q.status === "negociacion" || q.status === "pendiente") && q.lines.length);
  return (
    <div>
      <Heading icon="⌑" title="Comercial · A1 CRM" sub="Clientes, negociaciones, descuentos de Jefatura y pedidos" />
      <div className="kpis">
        {CLIENTS.map((c) => { const cr = clientCredit(v as unknown as SieState, c.id); return <Kpi key={c.id} k={c.name} v={soles(cr.available)} s={`Disponible de ${soles(cr.line)} · exposición ${soles(cr.exposure)}`} />; })}
      </div>
      <Section title={`Descuentos para Jefatura Comercial (${pending.length})`}>
        {pending.length ? pending.map((a) => {
          const q = v.quotes.find((x) => x.id === a.quoteId);
          return (
            <div className="card staff-card" key={a.id}>
              <div className="staff-meta"><b>{cname(a.clientId)} · {a.quoteId} · solicita {(a.requested * 100).toFixed(2)} %</b><span className="muted small">{fDate(a.created)}</span></div>
              <div className="row small" style={{ marginTop: 6 }}>
                {q?.lines.map((l) => <span key={l.sku} className="badge neutral">{PRODUCTS[l.sku].short} {l.qty} cj · margen {pct(grossMargin(l.sku, a.requested) * 100)} (mín {PRODUCTS[l.sku].minMargin * 100} %, máx desc. {pct(marginMaxDiscount(l.sku) * 100, 2)})</span>)}
              </div>
              <div className="staff-actions">
                <button className="btn sm" onClick={() => act.mutate({ op: "discount_decide", approvalId: a.id, decision: "aprobar" })}>Aprobar</button>
                <button className="btn danger sm" onClick={() => act.mutate({ op: "discount_decide", approvalId: a.id, decision: "rechazar" })}>Rechazar</button>
                <label className="field">Contraoferta %<input inputMode="decimal" value={counter[a.id] ?? ""} onChange={(e) => setCounter({ ...counter, [a.id]: e.target.value })} /></label>
                <button className="btn secondary sm" disabled={!counter[a.id]} onClick={() => act.mutate({ op: "discount_decide", approvalId: a.id, decision: "contraoferta", pct: Number((counter[a.id] ?? "0").replace(",", ".")) })}>Enviar contraoferta</button>
              </div>
            </div>
          );
        }) : <div className="notice">Sin solicitudes. Los descuentos hasta 5 % los resuelve el agente automáticamente.</div>}
      </Section>
      <Section title="Negociaciones activas">
        <Table head={["Cotización", "Cliente", "Productos", "Desc.", "Total", "Pago", "Estado", "Falta"]}>
          {quotes.map((q) => <tr key={q.id}><td>{q.id} v{q.version}</td><td>{cname(q.clientId)}</td><td>{q.lines.map((l) => `${l.qty} ${PRODUCTS[l.sku].short}`).join(", ")}</td><td>{(q.discountAgreed * 100).toFixed(2)} %</td><td>{soles(q.eval?.total ?? 0)}</td><td>{q.payment ?? "—"}</td><td><St v={q.status} /></td><td className="small muted">{q.eval?.issues.join("; ") || "Listo para aceptar"}</td></tr>)}
        </Table>
      </Section>
      <Section title="Pedidos (estados independientes)">
        <Table head={["Pedido", "Cliente", "Total", "ERP", "Disponibilidad", "Financiero", "Entregas"]}>
          {[...v.orders].reverse().map((o) => {
            const inv = v.invoices.filter((i) => i.orderId === o.id && i.kind === "venta");
            const bal = inv.reduce((a, i) => a + i.balance, 0);
            const fin = !inv.length ? (o.payment === "anticipado" ? "pagado (anticipo)" : o.financed > 0 ? "crédito conforme" : "pendiente") : bal <= 0.01 ? "pagado" : inv.some((i) => i.status === "vencida") ? "vencido" : inv.some((i) => i.status === "parcial") ? "pagado parcialmente" : "por cobrar";
            return <tr key={o.id}><td>{o.id}</td><td>{cname(o.clientId)}</td><td>{soles(o.total)}</td><td><St v={o.erp} /></td><td>{o.availability.replace(/_/g, " ")}</td><td>{fin}</td><td className="small">{v.deliveries.filter((d) => d.orderId === o.id).map((d) => `${d.id.split("-").pop()}: ${d.transport.replace(/_/g, " ")}${d.proposal ? " (propuesta)" : ""}`).join(" · ")}</td></tr>;
          })}
        </Table>
      </Section>
    </div>
  );
}
