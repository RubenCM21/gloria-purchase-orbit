import { useState } from "react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { internalQuery, useInternalAct } from "../data";
import { Bar, Heading, Kpi, Section, St, Table } from "../ui";
import { CLIENTS, PRODUCTS, SKUS } from "@/lib/sie/master";
import { fDate } from "@/lib/sie/time";
import { pct, soles } from "@/lib/sie/format";
import { clientCredit } from "@/lib/sie/commercial";
import type { SieState } from "@/lib/sie/types";

const cname = (id: string) => CLIENTS.find((c) => c.id === id)?.name ?? id;

export function Finanzas() {
  const { data: v } = useSuspenseQuery(internalQuery);
  const act = useInternalAct();
  const [tab, setTab] = useState<"cobranza" | "pagar" | "presupuesto" | "estados">("cobranza");
  const [p, setP] = useState({ clientId: "CLI-LA-001", amount: "", method: "Transferencia", reference: "" });
  const toVerify = v.payments.filter((x) => x.status === "por_verificar");
  const b = v.balances;
  const acc = (k: string) => b[k] ?? 0;
  const assets = ["Caja y bancos", "Cuentas por cobrar", "Inventario productos terminados", "Inventario materiales", "Producción en proceso", "Mercadería en tránsito"];
  const liabilities = ["Cuentas por pagar", "Anticipos de clientes", "IGV por pagar"];
  const k = v.kpis.finanzas;
  return (
    <div>
      <Heading icon="S/" title="Finanzas y Control de Gestión · A6" sub="Crédito automático, cobranza, cuentas por pagar, costos, presupuesto y resultados" />
      <div className="kpis">
        <Kpi k="Caja" v={soles(k.cash)} />
        <Kpi k="Cuentas por cobrar" v={soles(k.ar)} s={`Vencido ${soles(k.overdue)}`} />
        <Kpi k="Ventas netas" v={soles(k.revenue)} s={`Margen bruto ${pct(k.margin)}`} />
        <Kpi k="Resultado operativo" v={soles(k.result)} />
      </div>
      {toVerify.length > 0 && (
        <Section title="Abonos por verificar">
          <Table head={["Cliente", "Referencia", "Importe", "Medio", ""]}>
            {toVerify.map((x) => <tr key={x.id}><td>{cname(x.clientId)}</td><td>{x.reference}</td><td>{soles(x.amount)}</td><td>{x.method}</td><td className="row"><button className="btn sm" onClick={() => act.mutate({ op: "payment_verify", paymentId: x.id, ok: true })}>Verificado</button><button className="btn danger sm" onClick={() => act.mutate({ op: "payment_verify", paymentId: x.id, ok: false })}>No identificado</button></td></tr>)}
          </Table>
        </Section>
      )}
      <div className="tabs">{([["cobranza", "Crédito y cobranza"], ["pagar", "Cuentas por pagar"], ["presupuesto", "Presupuesto y costos"], ["estados", "Estados financieros"]] as const).map(([id, l]) => <button key={id} className={`tab ${tab === id ? "on" : ""}`} onClick={() => setTab(id)}>{l}</button>)}</div>
      {tab === "cobranza" && (
        <div className="stack">
          <Table head={["Cliente", "Línea", "Exposición", "Disponible", "Plazo"]}>
            {CLIENTS.map((c) => { const cr = clientCredit(v as unknown as SieState, c.id); return <tr key={c.id}><td>{c.name}</td><td>{soles(cr.line)}</td><td>{soles(cr.exposure)}</td><td>{soles(cr.available)}</td><td>{c.termDays ? `${c.termDays} días` : "Contado"}</td></tr>; })}
          </Table>
          <div className="card panel">
            <h2>Registrar pago</h2>
            <div className="row">
              <select className="inline-input" value={p.clientId} onChange={(e) => setP({ ...p, clientId: e.target.value })}>{CLIENTS.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
              <input className="inline-input" placeholder="Importe" inputMode="decimal" value={p.amount} onChange={(e) => setP({ ...p, amount: e.target.value })} style={{ width: 100 }} />
              <select className="inline-input" value={p.method} onChange={(e) => setP({ ...p, method: e.target.value })}>{["Transferencia", "Depósito", "Efectivo", "Yape", "Plin", "Tarjeta"].map((x) => <option key={x}>{x}</option>)}</select>
              <input className="inline-input" placeholder="Referencia" value={p.reference} onChange={(e) => setP({ ...p, reference: e.target.value })} />
              <button className="btn sm" disabled={!p.amount || !p.reference} onClick={() => act.mutate({ op: "payment_register", clientId: p.clientId, amount: Number(p.amount), method: p.method, reference: p.reference }, { onSuccess: () => setP({ ...p, amount: "", reference: "" }) })}>Registrar</button>
            </div>
            <p className="footnote">Se aplica automáticamente a las facturas más antiguas. Una referencia repetida se rechaza.</p>
          </div>
          <Table head={["Factura (simulada)", "Cliente", "Emisión", "Total", "Anticipo aplicado", "Saldo", "Vence", "Estado"]} empty="Sin facturas emitidas">
            {[...v.invoices].reverse().map((i) => <tr key={i.id}><td>{i.id}{i.kind === "anticipo" ? " · anticipo" : ""}</td><td>{cname(i.clientId)}</td><td>{fDate(i.issued)}</td><td>{soles(i.total)}</td><td>{soles(i.advanceApplied)}</td><td>{soles(i.balance)}</td><td>{fDate(i.due)}</td><td><St v={i.status} /></td></tr>)}
          </Table>
        </div>
      )}
      {tab === "pagar" && (
        <Table head={["Obligación", "Proveedor", "Origen", "Importe", "Vence", "Estado"]} empty="Sin obligaciones">
          {[...v.payables].reverse().slice(0, 40).map((x) => <tr key={x.id}><td>{x.id}</td><td>{x.supplier}</td><td>{x.source}</td><td>{soles(x.amount)}</td><td>{fDate(x.due)}</td><td><St v={x.status} /></td></tr>)}
        </Table>
      )}
      {tab === "presupuesto" && (
        <div className="stack">
          <Table head={["Centro de costos", "Presupuesto", "Comprometido", "Ejecutado", "Disponible", "Uso"]}>
            {v.budget.map((x) => { const used = ((x.executed + x.committed) / x.amount) * 100; return <tr key={x.id}><td>{x.name}</td><td>{soles(x.amount)}</td><td>{soles(x.committed)}</td><td>{soles(x.executed)}</td><td>{soles(x.amount - x.executed - x.committed)}</td><td style={{ width: 150 }}><div className="row"><Bar value={used} /><span className={`small ${used >= 80 ? "badge warn" : ""}`}>{used.toFixed(1)} %</span></div></td></tr>; })}
          </Table>
          <Table head={["Costo extraordinario", "Origen", "Centro", "Importe", "Fecha"]} empty="Sin gastos extraordinarios">
            {[...v.extras].reverse().slice(0, 20).map((x) => <tr key={x.id}><td>{x.concept}</td><td>{x.origin}</td><td>{x.center}</td><td>{soles(x.amount)}</td><td>{fDate(x.at)}</td></tr>)}
          </Table>
          <Table head={["Producto", "Venta neta (pedidos B2B)", "Costo estándar", "Margen"]}>
            {SKUS.map((sk) => { const lines = v.orders.flatMap((o) => o.lines.filter((l) => l.sku === sk)); const rev = lines.reduce((a, l) => a + l.amount, 0); const cost = lines.reduce((a, l) => a + l.qty * PRODUCTS[sk].stdCost, 0); return <tr key={sk}><td>{PRODUCTS[sk].name}</td><td>{soles(rev)}</td><td>{soles(cost)}</td><td>{rev ? pct(((rev - cost) / rev) * 100) : "N/D"}</td></tr>; })}
          </Table>
        </div>
      )}
      {tab === "estados" && (
        <div className="grid2">
          <div className="card panel"><h2>Estado de resultados</h2>
            {[["Ventas netas", k.revenue], ["Costo de ventas", -k.cogs], ["Gastos operativos y extraordinarios", -k.expenses], ["Resultado operativo", k.result]].map(([l, n]) => <div className="kv" key={String(l)}><span className="key">{l}</span><span className="value">{soles(Number(n))}</span></div>)}
          </div>
          <div className="card panel"><h2>Balance general (simplificado)</h2>
            {assets.map((a) => <div className="kv" key={a}><span className="key">{a}</span><span className="value">{soles(acc(a))}</span></div>)}
            <div className="kv"><span className="key"><b>Total activos</b></span><span className="value">{soles(assets.reduce((s, a) => s + acc(a), 0))}</span></div>
            {liabilities.map((a) => <div className="kv" key={a}><span className="key">{a}</span><span className="value">{soles(-acc(a))}</span></div>)}
            <div className="kv"><span className="key">Patrimonio + resultado</span><span className="value">{soles(assets.reduce((s, a) => s + acc(a), 0) + liabilities.reduce((s, a) => s + acc(a), 0))}</span></div>
          </div>
        </div>
      )}
    </div>
  );
}
