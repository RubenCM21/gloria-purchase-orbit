import { useState } from "react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { internalQuery, useInternalAct } from "../data";
import { Bar, Heading, Kpi, Section, St, Table } from "../ui";
import { useSimNow } from "../InternalShell";
import { CLIENTS, DRIVERS, EDGES, NODES, PRODUCTS, VEHICLES } from "@/lib/sie/master";
import { fDate, fTime } from "@/lib/sie/time";
import { tripPosition } from "@/lib/sie/logistics";
import { pct, soles } from "@/lib/sie/format";
import type { InternalView } from "@/lib/sie/views";

function MapView({ v, now }: { v: InternalView; now: number }) {
  const W = 100, H = 90;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="map" role="img" aria-label="Mapa sintético de la red vial con vehículos">
      {EDGES.map((e) => { const a = NODES[e.a], b = NODES[e.b]; if (!a || !b) return null; const inc = v.roads.find((r) => r.edgeId === e.id && r.until > now); return <g key={e.id}><line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={inc ? (inc.closed ? "#d8334f" : "#f0a020") : "#bcd0ee"} strokeWidth={inc ? 1.4 : 0.9} strokeDasharray={inc?.closed ? "2 1" : undefined} /><text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 0.8} fontSize="1.8" fill="#8296b5" textAnchor="middle">{e.id}</text></g>; })}
      {Object.entries(NODES).map(([k, n]) => <g key={k}><circle cx={n.x} cy={n.y} r={k === "PLANTA" ? 2.2 : k.startsWith("J_") ? 0.9 : 1.8} fill={k === "PLANTA" ? "#13254d" : k.startsWith("J_") ? "#9fb4d6" : "#0758d8"} /><text x={n.x} y={n.y + 4} fontSize="2.3" textAnchor="middle" fill="#13254d">{k.startsWith("J_") ? "" : n.name.split(" (")[0]}</text></g>)}
      {v.trips.filter((t) => t.status === "en_ruta").map((t) => { const p = tripPosition(t, now); return <g key={t.id}><circle cx={p.x} cy={p.y} r={1.9} fill="#c81929" stroke="#fff" strokeWidth="0.5" /><text x={p.x + 2.4} y={p.y - 1.5} fontSize="2.2" fill="#c81929" fontWeight="700">{t.vehicleId}</text></g>; })}
    </svg>
  );
}

export function Transporte() {
  const { data: v } = useSuspenseQuery(internalQuery);
  const now = useSimNow();
  const act = useInternalAct();
  const arrived = v.deliveries.filter((d) => (d.transport === "en_destino" || d.transport === "con_incidencia") && d.arrivedAt && !d.pod);
  const trips = [...v.trips].filter((t) => t.status !== "cancelado").sort((a, b) => b.depart - a.depart).slice(0, 20);
  return (
    <div>
      <Heading icon="🚚" title="Transporte y Distribución · A5 TMS" sub="Consolidación, ruteo con tráfico, seguimiento GPS/IoT simulado y constancias de entrega" />
      <div className="kpis">
        <Kpi k="En ruta" v={v.trips.filter((t) => t.status === "en_ruta").length} />
        <Kpi k="OTIF (compromiso original)" v={pct(v.kpis.tms.otifOriginal)} />
        <Kpi k="OTIF (último aceptado)" v={pct(v.kpis.tms.otifLast)} />
        <Kpi k="Utilización vehicular" v={pct(v.kpis.tms.utilization)} s="Por peso" />
      </div>
      {arrived.length > 0 && <Section title="Registrar constancia de entrega (POD)">{arrived.map((d) => <PodForm key={d.id} d={d} onSave={(op) => act.mutate(op)} order={v.orders.find((o) => o.id === d.orderId)} />)}</Section>}
      <div className="grid2">
        <Section title="Mapa · telemetría simulada"><MapView v={v} now={now} /><p className="footnote">Red vial sintética; posiciones calculadas por tramo y hora. Rojo: cierre; ámbar: congestión.</p></Section>
        <Section title="Flota">
          <Table head={["Vehículo", "Tipo", "Capacidad", "Estado", "Temp."]}>
            {VEHICLES.map((vh) => { const st = v.vehicles.find((x) => x.id === vh.id); return <tr key={vh.id}><td>{vh.id} · {vh.plate}</td><td>{vh.type}</td><td>{vh.kg} kg · {vh.pallets} pal</td><td><St v={st?.status ?? "operativo"} /></td><td>{st?.temp != null ? `${st.temp} °C` : "—"}</td></tr>; })}
          </Table>
          <div style={{ marginTop: 10 }}><Table head={["Conductor", "Turno", "Disponible"]}>{DRIVERS.map((d) => { const st = v.drivers.find((x) => x.id === d.id); return <tr key={d.id}><td>{d.id} {d.name}</td><td>{d.shift[0]}:00–{d.shift[1]}:00</td><td>{st?.available ? "Sí" : `No, hasta ${fTime(st?.until)}`}</td></tr>; })}</Table></div>
        </Section>
      </div>
      <Section title="Viajes">
        <Table head={["Viaje", "Fecha", "Vehículo", "Salida", "Paradas y ETA", "Carga", "Km", "Costo", "Estado"]}>
          {trips.map((t) => (
            <tr key={t.id}><td>{t.id}</td><td>{fDate(t.date).slice(0, 9)}</td><td>{t.vehicleId} · {t.driverId}</td><td>{fTime(t.depart)}</td>
              <td className="small">{t.stops.map((st) => { const d = v.deliveries.find((x) => x.id === st.deliveryId); return <div key={st.deliveryId}>{CLIENTS.find((c) => c.id === d?.clientId)?.name} · {fTime(st.arrive)}{st.done ? " ✓" : ""}</div>; })}</td>
              <td style={{ width: 120 }}><Bar value={(t.kg / (VEHICLES.find((x) => x.id === t.vehicleId)?.kg ?? 8000)) * 100} /><span className="small">{t.kg} kg · {t.pallets} pal</span></td><td>{t.km}</td><td>{soles(t.cost)}</td><td><St v={t.status} /></td></tr>
          ))}
        </Table>
      </Section>
    </div>
  );
}
function PodForm({ d, order, onSave }: { d: InternalView["deliveries"][number]; order: InternalView["orders"][number] | undefined; onSave: (op: Record<string, unknown>) => void }) {
  const [receiver, setReceiver] = useState(CLIENTS.find((c) => c.id === d.clientId)?.contact ?? "");
  const [qty, setQty] = useState<Record<string, string>>(Object.fromEntries(d.lines.map((l) => [l.sku, String(l.qty)])));
  const [notes, setNotes] = useState("");
  const [ref, setRef] = useState("");
  const cod = order?.payment === "contra_entrega";
  const amount = d.lines.reduce((a, l) => a + Number(qty[l.sku] ?? 0) * (order?.lines.find((x) => x.sku === l.sku)?.netPrice ?? 0), 0) * 1.18;
  return (
    <div className="card staff-card">
      <div className="staff-meta"><b>{d.id} · {CLIENTS.find((c) => c.id === d.clientId)?.name}</b><span className="small muted">Llegó {fTime(d.arrivedAt)} {d.hold ? `· ${d.hold}` : ""}</span></div>
      <div className="staff-actions">
        <label className="field comment">Receptor<input value={receiver} onChange={(e) => setReceiver(e.target.value)} /></label>
        {d.lines.map((l) => <label key={l.sku} className="field">{PRODUCTS[l.sku].short} recibidas<input inputMode="numeric" value={qty[l.sku] ?? ""} onChange={(e) => setQty({ ...qty, [l.sku]: e.target.value })} /></label>)}
        <label className="field comment">Observaciones<input value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        {cod && <label className="field comment">Ref. cobro contra entrega ({soles(amount)})<input value={ref} onChange={(e) => setRef(e.target.value)} /></label>}
        <button className="btn sm" disabled={!receiver || (cod && !ref)} onClick={() => onSave({ op: "pod", deliveryId: d.id, receiver, notes, lines: d.lines.map((l) => ({ sku: l.sku, qty: Number(qty[l.sku] ?? 0) })), ...(cod ? { pay: { method: "Efectivo/Transferencia", amount: Math.round(amount * 100) / 100, reference: ref } } : {}) })}>Firmar constancia</button>
      </div>
    </div>
  );
}
