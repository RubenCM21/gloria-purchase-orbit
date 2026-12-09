import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CLIENTS, PRODUCTS, type Sku } from "@/lib/sie/master";
import { fDate, fDateTime, fTime, isoDay } from "@/lib/sie/time";
import { soles } from "@/lib/sie/format";
import type { ClientView } from "@/lib/sie/views";
import { sendChat } from "@/lib/sie.functions";
import { clientQuery, useClientAct } from "./data";
import { Bar, Brand, Empty, St } from "./ui";

const PAY_LABEL: Record<string, string> = { anticipado: "Contado anticipado", contra_entrega: "Contado contra entrega", credito: "Crédito", abono_credito: "Abono inicial + crédito" };

export function ClientPortal({ clientId }: { clientId: string }) {
  const { data: v } = useSuspenseQuery(clientQuery(clientId));
  const navigate = useNavigate();
  const [tab, setTab] = useState<"cotizacion" | "catalogo" | "pedidos" | "pagos" | "avisos">("cotizacion");
  const unread = v.notices.filter((n) => !n.read).length;
  return (
    <div>
      <header className="topbar">
        <Brand title="Agente Comercial Gloria" sub="Portal del cliente · A1 Comercial y CRM" />
        <div className="top-meta" style={{ marginLeft: "auto" }}>
          <span>Fecha operativa: <b>{fDate(v.now)} {fTime(v.now)}</b></span>
          <Link to="/interno" className="btn outline sm">Portal interno →</Link>
        </div>
      </header>
      <main className="workspace">
        <div className="card client-bar">
          <label className="small muted" htmlFor="cliente">Cliente activo</label>
          <select id="cliente" value={clientId} onChange={(e) => void navigate({ to: "/", search: { cliente: e.target.value } })}>
            {CLIENTS.map((c) => <option key={c.id} value={c.id}>{c.name} — {c.legal}</option>)}
          </select>
          <div className="credit">
            <span className={`badge ${v.credit.line > 0 ? "success" : "neutral"}`}>{v.credit.line > 0 ? `Línea ${soles(v.credit.line)} · ${v.credit.termDays} días` : "Sin línea de crédito (contado)"}</span>
            {v.credit.line > 0 ? <small>Disponible {soles(v.credit.available)}</small> : null}
            {v.credit.favor > 0 ? <span className="badge neutral">Saldo a favor {soles(v.credit.favor)}</span> : null}
          </div>
        </div>
        <div className="portal">
          <Chat v={v} clientId={clientId} />
          <div>
            <div className="tabs" role="tablist">
              {([["cotizacion", "Cotización"], ["catalogo", "Catálogo"], ["pedidos", `Mis pedidos (${v.orders.length})`], ["pagos", "Pagos y crédito"], ["avisos", `Avisos${unread ? ` (${unread})` : ""}`]] as const).map(([k, l]) => (
                <button key={k} role="tab" aria-selected={tab === k} className={`tab ${tab === k ? "on" : ""}`} onClick={() => setTab(k)}>{l}</button>
              ))}
            </div>
            {tab === "cotizacion" && <QuotePanel v={v} clientId={clientId} />}
            {tab === "catalogo" && <Catalog v={v} clientId={clientId} />}
            {tab === "pedidos" && <Orders v={v} clientId={clientId} />}
            {tab === "pagos" && <Payments v={v} />}
            {tab === "avisos" && <Notices v={v} clientId={clientId} />}
          </div>
        </div>
      </main>
    </div>
  );
}

function Chat({ v, clientId }: { v: ClientView; clientId: string }) {
  const [text, setText] = useState("");
  const send = useServerFn(sendChat);
  const qc = useQueryClient();
  const act = useClientAct(clientId);
  const box = useRef<HTMLDivElement>(null);
  const m = useMutation({
    mutationFn: (t: string) => send({ data: { clientId, text: t } }),
    onSuccess: () => { setText(""); void qc.invalidateQueries({ queryKey: ["sie"] }); },
    onError: () => toast.error("No se pudo enviar el mensaje. Tu texto se conserva."),
  });
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [v.chat.length, m.isPending]);
  const submit = () => { const t = text.trim(); if (t && !m.isPending) m.mutate(t); };
  const lastCard = v.chat.map((x, i) => (x.card ? i : -1)).reduce((a, b) => Math.max(a, b), -1);
  return (
    <div className="card chat-card">
      <div className="summary-header">
        <h2 style={{ fontSize: 15 }}>Chat comercial · {v.client.name}</h2>
        <button className="btn outline sm" onClick={() => act.mutate({ op: "reset_chat" })}>Reiniciar chat</button>
      </div>
      <div className="chat-messages" ref={box} style={{ maxHeight: 560 }}>
        {v.chat.length === 0 && (
          <div className="chat-row"><div className="avatar">🤖</div><div className="bubble">Hola, {v.client.contact}. Soy el agente comercial de Gloria. Cuéntame qué productos necesitas, por ejemplo: «300 cajas de leche UHT y 100 de evaporada para el viernes, a crédito».</div></div>
        )}
        {v.chat.map((msg, i) => (
          <div key={i}>
            <div className={`chat-row ${msg.role === "user" ? "client" : ""}`}>
              {msg.role === "assistant" && <div className="avatar">🤖</div>}
              <div><div className="bubble">{msg.text}</div><div className="msg-meta">{fTime(msg.at)}</div></div>
            </div>
            {i === lastCard && v.quote && v.quote.lines.length > 0 && <div style={{ marginLeft: 42 }}><QuoteSheet v={v} clientId={clientId} compact /></div>}
          </div>
        ))}
        {m.isPending && <div className="chat-row"><div className="avatar">🤖</div><div className="bubble">Consultando disponibilidad, crédito y transporte…</div></div>}
      </div>
      <div style={{ padding: "0 14px 14px" }}>
        {v.aiDown && <div className="notice warn" style={{ marginBottom: 8 }}>Asistente de IA no disponible: modo guiado activo. Las reglas y cálculos siguen funcionando.</div>}
        <div className="chat-actions">
          {["¿Cuál es el estado de mis pedidos?", "Entrega única a crédito", "Quiero un descuento de 5 %", "¿Cuánto debo y cuándo vence?"].map((q) => <button key={q} className="quick-btn" onClick={() => m.mutate(q)} disabled={m.isPending}>{q}</button>)}
        </div>
        <div className="composer">
          <textarea aria-label="Mensaje" placeholder="Escribe tu solicitud…" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } }} />
          <button aria-label="Enviar" onClick={submit} disabled={m.isPending || !text.trim()}>➤</button>
        </div>
      </div>
    </div>
  );
}

function QuoteSheet({ v, clientId, compact }: { v: ClientView; clientId: string; compact?: boolean }) {
  const q = v.quote;
  const ev = q?.eval;
  if (!q || !ev || !q.lines.length) return <div className="card panel"><Empty>Aún no hay productos en la cotización. Escríbelos en el chat o agrégalos desde el catálogo.</Empty></div>;
  const balance = ev.total - (q.payment === "anticipado" ? ev.total : q.payment === "abono_credito" ? ev.requiredAdvance : 0);
  return (
    <div className="card summary" style={{ marginTop: compact ? 6 : 0 }}>
      <div className="summary-header"><h2>Ficha de cotización {q.id}</h2><span className="badge neutral">v{q.version} · vigente hasta {fDate(q.validUntil)}</span></div>
      <div style={{ padding: "12px 20px 0" }}>
        <div className="small"><b>{v.client.legal}</b></div>
        <table className="data-table" style={{ marginTop: 8 }}>
          <thead><tr><th>Producto</th><th>Cajas</th><th>Lista</th><th>Desc.</th><th>Neto</th><th>Importe</th></tr></thead>
          <tbody>{ev.lines.map((l) => <tr key={l.sku}><td>{PRODUCTS[l.sku].name}</td><td>{l.qty}</td><td>{soles(l.listPrice)}</td><td>{(l.discount * 100).toFixed(2)} %</td><td>{soles(l.netPrice)}</td><td>{soles(l.amount)}</td></tr>)}</tbody>
        </table>
      </div>
      <div className="summary-body">
        <div className="kv"><span className="key">Subtotal</span><span className="value">{soles(ev.subtotal)}</span></div>
        <div className="kv"><span className="key">IGV 18 %</span><span className="value">{soles(ev.igv)}</span></div>
        <div className="kv"><span className="key">Total</span><span className="value">{soles(ev.total)}</span></div>
        <div className="kv"><span className="key">Modalidad de pago</span><span className="value">{q.payment ? PAY_LABEL[q.payment] : "—"}</span></div>
        <div className="kv"><span className="key">Abono requerido</span><span className="value">{soles(ev.requiredAdvance)} {ev.advancePaid > 0 ? `(verificado ${soles(ev.advancePaid)})` : ""}</span></div>
        <div className="kv"><span className="key">Saldo {q.payment === "credito" || q.payment === "abono_credito" ? `a ${v.credit.termDays} días` : ""}</span><span className="value">{soles(Math.max(0, balance))}</span></div>
        {ev.deliveries.map((d, i) => (
          <div className="kv" key={i} style={{ gridColumn: "1/-1" }}><span className="key">Entrega {i + 1}</span><span className="value">{fDate(d.date)} · {d.window[0]}:00–{d.window[1]}:00 · {d.lines.map((l) => `${l.qty} ${PRODUCTS[l.sku].short}`).join(", ")}</span></div>
        ))}
        <div className="kv" style={{ gridColumn: "1/-1" }}><span className="key">Dirección y contacto</span><span className="value">{q.address} · {q.contact}</span></div>
      </div>
      <div style={{ padding: "0 20px 10px" }}>
        {ev.availability && <div className="notice small" style={{ marginBottom: 8 }}>{ev.availability}. {ev.availability.includes("futuro") || ev.availability.includes("adicional") ? "Las fechas basadas en producción futura son proyecciones factibles sujetas a Calidad." : ""}</div>}
        {ev.issues.length > 0 && <div className="notice warn small">{ev.issues.map((x) => <div key={x}>• {x}</div>)}</div>}
      </div>
      <div className="summary-footer">
        <AcceptButton v={v} clientId={clientId} />
        <span className="footnote">Al aceptar, el sistema revalida y registra el pedido automáticamente en ERP, sin otra confirmación.</span>
      </div>
    </div>
  );
}

function QuotePanel({ v, clientId }: { v: ClientView; clientId: string }) {
  const act = useClientAct(clientId);
  const q = v.quote;
  const [disc, setDisc] = useState("");
  const [addr, setAddr] = useState<string | null>(null);
  const [pay, setPay] = useState({ amount: "", method: "Transferencia", reference: "" });
  return (
    <div className="stack">
      <div className="card panel">
        <h2>Carrito</h2>
        {(q?.lines ?? []).map((l) => <CartLine key={l.sku} sku={l.sku} qty={l.qty} onSet={(n) => act.mutate({ op: "set_line", sku: l.sku, qty: n })} />)}
        {!q?.lines.length && <p>El carrito está vacío.</p>}
        <div className="row" style={{ marginTop: 10 }}>
          {(Object.keys(PRODUCTS) as Sku[]).filter((k) => !q?.lines.some((l) => l.sku === k)).map((k) => <button key={k} className="btn secondary sm" onClick={() => act.mutate({ op: "set_line", sku: k, qty: PRODUCTS[k].minLot })}>+ {PRODUCTS[k].short}</button>)}
        </div>
      </div>
      {q && q.lines.length > 0 && (
        <div className="card panel stack">
          <h2>Condiciones</h2>
          <div className="row">
            <label className="field" style={{ maxWidth: 160 }}>Descuento (%)
              <input inputMode="decimal" placeholder={(q.discountAgreed * 100).toFixed(2)} value={disc} onChange={(e) => setDisc(e.target.value)} />
            </label>
            <button className="btn secondary sm" style={{ alignSelf: "end" }} disabled={!disc} onClick={() => { act.mutate({ op: "discount", pct: Number(disc.replace(",", ".")) }); setDisc(""); }}>Solicitar</button>
            <span className="small muted" style={{ alignSelf: "end" }}>Acordado {(q.discountAgreed * 100).toFixed(2)} %{q.approvalPending ? " · en Jefatura" : ""}</span>
          </div>
          <div className="row">
            <span className="small" style={{ fontWeight: 700 }}>Entrega:</span>
            <button className={`tab ${q.deliveryMode === "unica" ? "on" : ""}`} onClick={() => act.mutate({ op: "delivery", mode: "unica", date: q.requestedDate ? isoDay(q.requestedDate) : null })}>Única</button>
            <button className={`tab ${q.deliveryMode === "parcial" ? "on" : ""}`} onClick={() => act.mutate({ op: "delivery", mode: "parcial", date: q.requestedDate ? isoDay(q.requestedDate) : null })}>Parcial</button>
            <label className="small muted">Fecha deseada <input type="date" className="inline-input" value={q.requestedDate ? isoDay(q.requestedDate) : ""} min={isoDay(v.now)} onChange={(e) => act.mutate({ op: "delivery", mode: q.deliveryMode ?? "unica", date: e.target.value || null })} /></label>
          </div>
          <div className="row">
            <span className="small" style={{ fontWeight: 700 }}>Pago:</span>
            {(["anticipado", "contra_entrega", "credito", "abono_credito"] as const).filter((m) => v.credit.line > 0 || (m !== "credito" && m !== "abono_credito")).map((m) => (
              <button key={m} className={`tab ${q.payment === m ? "on" : ""}`} onClick={() => act.mutate({ op: "payment", mode: m })}>{PAY_LABEL[m]}</button>
            ))}
          </div>
          {q.eval && q.eval.requiredAdvance > q.eval.advancePaid && (q.payment === "anticipado" || q.payment === "abono_credito") && (
            <div className="notice">
              <div className="small" style={{ marginBottom: 6 }}>Registra tu abono de {soles(q.eval.requiredAdvance - q.eval.advancePaid)}; Finanzas lo verificará.</div>
              <div className="row">
                <input className="inline-input" placeholder="Importe" inputMode="decimal" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} style={{ width: 100 }} />
                <select className="inline-input" value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>{["Transferencia", "Depósito", "Yape", "Plin", "Tarjeta"].map((x) => <option key={x}>{x}</option>)}</select>
                <input className="inline-input" placeholder="N.º de operación" value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} />
                <button className="btn sm" disabled={!pay.amount || !pay.reference} onClick={() => act.mutate({ op: "declare_payment", amount: Number(pay.amount), method: pay.method, reference: pay.reference }, { onSuccess: () => setPay({ amount: "", method: "Transferencia", reference: "" }) })}>Registrar abono</button>
              </div>
            </div>
          )}
          <label className="field">Dirección de esta entrega
            <input value={addr ?? q.address} onChange={(e) => setAddr(e.target.value)} onBlur={() => { if (addr !== null && addr !== q.address) act.mutate({ op: "address", address: addr }); setAddr(null); }} />
          </label>
        </div>
      )}
      {q && q.eval && q.lines.length > 0 && (
        <div className="card panel">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <div><div className="small muted">Total con IGV</div><div className="metric" style={{ fontSize: 22 }}>{soles(q.eval.total)}</div></div>
            <AcceptButton v={v} clientId={clientId} />
          </div>
          {q.eval.issues.length > 0 ? <div className="notice warn small" style={{ marginTop: 10 }}>{q.eval.issues.map((x) => <div key={x}>• {x}</div>)}</div> : <p className="small" style={{ marginTop: 8 }}>La ficha completa está en el chat. Al aceptar, el pedido se registra automáticamente.</p>}
        </div>
      )}
    </div>
  );
}
function AcceptButton({ v, clientId }: { v: ClientView; clientId: string }) {
  const act = useClientAct(clientId);
  const q = v.quote;
  if (!q?.eval) return null;
  return (
    <button className="btn" disabled={!q.eval.ready || act.isPending || q.status === "aceptada"} onClick={() => act.mutate({ op: "accept", version: q.version, key: `${q.id}-v${q.version}` }, { onSuccess: (r) => toast(r.message) })}>
      {q.status === "aceptada" ? "Aceptada" : "Aceptar condiciones"}
    </button>
  );
}
function CartLine({ sku, qty, onSet }: { sku: Sku; qty: number; onSet: (n: number) => void }) {
  const [val, setVal] = useState(String(qty));
  useEffect(() => setVal(String(qty)), [qty]);
  return (
    <div className="line-row">
      <span>{PRODUCTS[sku].name} <span className="muted small">· {PRODUCTS[sku].pack}</span></span>
      <input className="qty-input" aria-label={`Cajas de ${PRODUCTS[sku].short}`} inputMode="numeric" value={val} onChange={(e) => setVal(e.target.value)} onBlur={() => { const n = Number(val); if (Number.isFinite(n) && n !== qty) onSet(n); }} />
      <button className="btn danger sm" onClick={() => onSet(0)}>Quitar</button>
    </div>
  );
}

function Catalog({ v, clientId }: { v: ClientView; clientId: string }) {
  const act = useClientAct(clientId);
  return (
    <div className="cards">
      {v.catalog.map((p) => (
        <div key={p.sku} className="card item-card">
          <img className="product-img" src={`/assets/leche-${p.image}.svg`} alt={`Ilustración de ${p.name}`} loading="lazy" width={280} height={150} />
          <h3>{p.name}</h3>
          <p>{p.unit} · {p.pack}{p.cold ? " · Refrigerado" : ""}</p>
          <div className="metric">{soles(p.listPrice)} <span className="small muted">por caja sin IGV</span></div>
          <div className="card-actions"><button className="btn sm" onClick={() => act.mutate({ op: "set_line", sku: p.sku, qty: (v.quote?.lines.find((l) => l.sku === p.sku)?.qty ?? 0) + 50 }, { onSuccess: () => toast("Agregado al carrito (+50 cajas)") })}>Agregar 50 cajas</button></div>
        </div>
      ))}
    </div>
  );
}

function Orders({ v, clientId }: { v: ClientView; clientId: string }) {
  const act = useClientAct(clientId);
  if (!v.orders.length) return <div className="card panel"><Empty>Aún no tienes pedidos. Cuando aceptes una cotización aparecerá aquí con su seguimiento.</Empty></div>;
  return (
    <div className="stack">
      {v.orders.map((o) => {
        const paid = o.invoices.filter((i) => i.kind === "venta");
        const due = paid.reduce((a, i) => a + i.balance, 0);
        return (
          <div className="card panel" key={o.id}>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <h2 style={{ margin: 0 }}>{o.id}</h2>
              <div className="row"><St v={o.erp} />{due > 0 ? <span className="badge warn">Pendiente de pago {soles(due)}</span> : paid.length && paid.every((i) => i.balance <= 0) && o.erp === "completado" ? <span className="badge success">Pedido cerrado</span> : null}</div>
            </div>
            <p className="small">{o.lines.map((l) => `${l.qty} ${PRODUCTS[l.sku].short}`).join(", ")} · Total {soles(o.total)} · {PAY_LABEL[o.payment]}</p>
            {o.deliveries.map((d) => (
              <div key={d.id} className="staff-card card" style={{ margin: "8px 0" }}>
                <div className="staff-meta"><b className="small">{d.id}</b><span className="badge neutral">{d.status}</span></div>
                <div className="row small muted" style={{ marginTop: 6 }}>
                  <span>{fDate(d.date)} · {d.window[0]}:00–{d.window[1]}:00</span>
                  {d.originalDate !== d.date && <span>(original {fDate(d.originalDate)})</span>}
                  {d.eta && <span>· ETA {fTime(d.eta)}</span>}
                  {d.vehicle && <span>· {d.vehicle}</span>}
                </div>
                <div style={{ marginTop: 8 }}><Bar value={d.progress} /></div>
                {d.pod && <p className="small">Recibido por {d.pod.receiver} el {fDateTime(d.pod.at)}{d.delivered.some((x, i) => x.qty !== d.lines[i]?.qty) ? ` · ${d.delivered.map((x) => `${x.qty} ${PRODUCTS[x.sku].short}`).join(", ")}` : ""}</p>}
                {d.proposal && (
                  <div className="notice warn small" style={{ marginTop: 8 }}>
                    {d.proposal.reason}. Propuesta: {fDate(d.proposal.date)}.
                    <div style={{ marginTop: 6 }}><button className="btn sm" onClick={() => act.mutate({ op: "accept_date", deliveryId: d.id })}>Aceptar nueva fecha</button></div>
                  </div>
                )}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function Payments({ v }: { v: ClientView }) {
  return (
    <div className="stack">
      <div className="kpis">
        <div className="card kpi"><div className="k">Línea</div><div className="v">{soles(v.credit.line)}</div></div>
        <div className="card kpi"><div className="k">Disponible</div><div className="v">{soles(v.credit.available)}</div></div>
        <div className="card kpi"><div className="k">Deuda vigente</div><div className="v">{soles(v.invoices.reduce((a, i) => a + i.balance, 0))}</div></div>
      </div>
      <div className="table-wrap">
        <table className="data-table">
          <thead><tr><th>Factura (simulada)</th><th>Total</th><th>Saldo</th><th>Vence</th><th>Estado</th></tr></thead>
          <tbody>{v.invoices.length ? v.invoices.map((i) => <tr key={i.id}><td>{i.id}{i.kind === "anticipo" ? " · anticipo" : ""}</td><td>{soles(i.total)}</td><td>{soles(i.balance)}</td><td>{fDate(i.due)}</td><td><St v={i.status} /></td></tr>) : <tr><td colSpan={5}><Empty>Sin facturas</Empty></td></tr>}</tbody>
        </table>
      </div>
      <div className="table-wrap">
        <table className="data-table">
          <thead><tr><th>Pago</th><th>Importe</th><th>Medio</th><th>Fecha</th><th>Estado</th></tr></thead>
          <tbody>{v.payments.length ? v.payments.map((p) => <tr key={p.id}><td>{p.reference}</td><td>{soles(p.amount)}</td><td>{p.method}</td><td>{fDate(p.at)}</td><td><St v={p.status} /></td></tr>) : <tr><td colSpan={5}><Empty>Sin pagos registrados</Empty></td></tr>}</tbody>
        </table>
      </div>
    </div>
  );
}
function Notices({ v, clientId }: { v: ClientView; clientId: string }) {
  const act = useClientAct(clientId);
  const unread = v.notices.some((n) => !n.read);
  useEffect(() => { if (unread) act.mutate({ op: "read_notices" }); }, [unread]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="card">
      {v.notices.length ? v.notices.map((n) => <div key={n.id} className="event" style={{ gridTemplateColumns: "120px minmax(0,1fr)" }}><span className="muted">{fDateTime(n.at)}</span><span>{n.text}</span></div>) : <Empty>Sin avisos todavía.</Empty>}
    </div>
  );
}
