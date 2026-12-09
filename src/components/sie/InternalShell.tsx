import type { ModulePath } from "@/lib/sie/types";
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { snapshots } from "@/lib/sie.functions";
import { fDate, fDateTime, fTime, isoDay, parseLima } from "@/lib/sie/time";
import { internalQuery, useInternalAct } from "./data";
import { Brand } from "./ui";

export const MENU: { to: ModulePath; icon: string; label: string; code: string }[] = [
  { to: "/interno", icon: "◎", label: "Torre de Control", code: "A0" },
  { to: "/interno/comercial", icon: "⌑", label: "Comercial", code: "A1" },
  { to: "/interno/planeamiento", icon: "▥", label: "Planeamiento", code: "A2" },
  { to: "/interno/produccion", icon: "⚙", label: "Producción", code: "A2 MES" },
  { to: "/interno/activos", icon: "🛠", label: "Activos y Mantenimiento", code: "PM" },
  { to: "/interno/abastecimiento", icon: "▤", label: "Abastecimiento y Compras", code: "A3" },
  { to: "/interno/calidad", icon: "✓", label: "Calidad", code: "QMS" },
  { to: "/interno/almacenes", icon: "◫", label: "Almacenes", code: "A4" },
  { to: "/interno/transporte", icon: "🚚", label: "Transporte", code: "A5" },
  { to: "/interno/finanzas", icon: "S/", label: "Finanzas", code: "A6" },
  { to: "/interno/bi", icon: "◔", label: "Inteligencia Empresarial", code: "BI" },
  { to: "/interno/simulacion", icon: "⚡", label: "Centro de Simulación", code: "SIM" },
  { to: "/interno/configuracion", icon: "≡", label: "Configuración", code: "CFG" },
  { to: "/interno/auditoria", icon: "▨", label: "Historial y Auditoría", code: "LOG" },
];

export function useSimNow(): number {
  const { data } = useSuspenseQuery(internalQuery);
  const [t, setT] = useState(data.clock.realAt);
  useEffect(() => { setT(Date.now()); const i = setInterval(() => setT(Date.now()), 1000); return () => clearInterval(i); }, []);
  return data.clock.running ? data.clock.simAt + Math.max(0, t - data.clock.realAt) * data.clock.speed : data.clock.simAt;
}

const SPEEDS = [1, 10, 60, 300, 600, 3600, 86400];

function ClockBar() {
  const { data } = useSuspenseQuery(internalQuery);
  const now = useSimNow();
  const act = useInternalAct();
  const snap = useServerFn(snapshots);
  const qc = useQueryClient();
  const [date, setDate] = useState("");
  const [time, setTime] = useState("08:00");
  const [open, setOpen] = useState(false);
  const list = useQuery({ queryKey: ["sie", "snaps"], queryFn: () => snap({ data: { action: "list" } }), enabled: open });
  const sm = useMutation({
    mutationFn: (d: { action: "save" | "restore" | "reset" | "export"; name?: string; id?: string }) => snap({ data: d }),
    onSuccess: (r, d) => {
      if (d.action === "export" && r.export) {
        const url = URL.createObjectURL(new Blob([r.export], { type: "application/json" }));
        const a = document.createElement("a"); a.href = url; a.download = `sie-gloria-operaciones-${isoDay(now)}.json`; a.click(); URL.revokeObjectURL(url);
      } else toast(r.message);
      void qc.invalidateQueries({ queryKey: ["sie"] });
    },
    onError: () => toast.error("No se pudo completar la operación"),
  });
  const realLima = data.clock.realAt;
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return (
    <div className="clockbar">
      <div>
        <div className="clock-time">{mounted ? fTime(now, true) : "--:--:--"}</div>
        <div className="clock-date">{mounted ? `${fDate(now)} · real ${fTime(realLima)}` : "Reloj operativo"}</div>
      </div>
      <button className={`clock-btn ${data.clock.running ? "on" : ""}`} onClick={() => act.mutate({ op: data.clock.running ? "clock_pause" : "clock_play" })} aria-label={data.clock.running ? "Pausar" : "Continuar"}>{data.clock.running ? "❚❚ Pausar" : "▶ Continuar"}</button>
      <select className="clock-select" aria-label="Velocidad" value={data.clock.speed} onChange={(e) => act.mutate({ op: "clock_speed", speed: Number(e.target.value) })}>
        {SPEEDS.map((s) => <option key={s} value={s}>{s.toLocaleString("es-PE")}×</option>)}
      </select>
      <button className="clock-btn" onClick={() => act.mutate({ op: "clock_next" })}>⏭ Próximo evento</button>
      <button className="clock-btn" onClick={() => setOpen(!open)} aria-expanded={open}>📅 Calendario</button>
      {open && (
        <div className="card" style={{ position: "absolute", top: 72, right: 20, zIndex: 40, padding: 14, width: 340 }}>
          <div className="small" style={{ fontWeight: 800, marginBottom: 6 }}>Avanzar hasta</div>
          <div className="row">
            <input type="date" className="inline-input" value={date} min={isoDay(now)} onChange={(e) => setDate(e.target.value)} />
            <input type="time" className="inline-input" value={time} onChange={(e) => setTime(e.target.value)} />
            <button className="btn sm" disabled={!date} onClick={() => { const t = parseLima(date, time); if (t) act.mutate({ op: "clock_advance", to: t }); }}>Avanzar</button>
          </div>
          <p className="footnote">Se procesan en orden todos los eventos intermedios. Para volver atrás se restaura un punto.</p>
          <div className="row" style={{ marginTop: 8 }}>
            <button className="btn secondary sm" onClick={() => sm.mutate({ action: "save", name: `Punto ${fDateTime(now)}` })}>Guardar punto</button>
            <button className="btn outline sm" onClick={() => act.mutate({ op: "clock_reset" })}>Reiniciar reloj</button>
          </div>
          <div className="small" style={{ fontWeight: 800, margin: "10px 0 4px" }}>Puntos de simulación</div>
          {(list.data?.list ?? []).map((p) => (
            <div key={p.id} className="row small" style={{ justifyContent: "space-between", padding: "4px 0" }}>
              <span>{p.name}</span>
              <button className="link-btn" onClick={() => { if (confirm(`¿Restaurar "${p.name}"? Se recupera ese estado empresarial.`)) sm.mutate({ action: "restore", id: p.id }); }}>Restaurar</button>
            </div>
          ))}
          {list.data && !list.data.list.length && <p className="footnote">Aún no hay puntos guardados.</p>}
          <hr style={{ margin: "10px 0", borderColor: "var(--border)" }} />
          <div className="row">
            <button className="btn outline sm" onClick={() => sm.mutate({ action: "export" })}>Exportar copia</button>
            <button className="btn danger sm" onClick={() => { if (confirm("¿Reiniciar todo el sistema? Se eliminan pedidos, pagos e incidencias y se restauran las condiciones iniciales. Exporta una copia antes si la necesitas.")) sm.mutate({ action: "reset" }); }}>Reiniciar sistema</button>
          </div>
        </div>
      )}
    </div>
  );
}

export function InternalShell({ children }: { children: ReactNode }) {
  const { data } = useSuspenseQuery(internalQuery);
  const active = data.incidents.filter((i) => i.status === "activa" || i.status === "en_tratamiento").length;
  return (
    <div>
      <header className="topbar" style={{ position: "sticky" }}>
        <Brand title="SIE Gloria" sub="Portal interno · 7 agentes" />
        <div style={{ marginLeft: "auto" }} className="row">
          <ClockBar />
          <Link to="/interno/simulacion" className="btn outline sm">⚡ Incidencias {active}</Link>
          <Link to="/interno" className="btn outline sm">🔔 {data.decisions.length}</Link>
          <span className="user-badge small">Administrador</span>
          <Link to="/" className="btn sm">Portal cliente</Link>
        </div>
      </header>
      <div className="layout">
        <nav className="sidebar" aria-label="Módulos">
          {MENU.map((m) => (
            <Link key={m.to} to={m.to} className="side-link" activeOptions={{ exact: m.to === "/interno" }}>
              <span aria-hidden style={{ width: 22, textAlign: "center" }}>{m.icon}</span><span>{m.label}</span>
            </Link>
          ))}
        </nav>
        <main className="workspace">{children}</main>
      </div>
    </div>
  );
}
