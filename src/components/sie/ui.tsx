import type { ReactNode } from "react";

export function Heading({ icon, title, sub, right }: { icon: string; title: string; sub: string; right?: ReactNode }) {
  return (
    <div className="page-heading" style={{ justifyContent: "space-between" }}>
      <div className="row" style={{ gap: 14, flexWrap: "nowrap", minWidth: 0 }}>
        <div className="heading-icon" aria-hidden>{icon}</div>
        <div style={{ minWidth: 0 }}><h1>{title}</h1><p>{sub}</p></div>
      </div>
      {right}
    </div>
  );
}
export function Kpi({ k, v, s }: { k: string; v: ReactNode; s?: ReactNode }) {
  return <div className="card kpi"><div className="k">{k}</div><div className="v">{v}</div>{s ? <div className="s">{s}</div> : null}</div>;
}
export function Section({ title, children, right, collapsed = false }: { title: string; children: ReactNode; right?: ReactNode; collapsed?: boolean }) {
  if (collapsed) return <details><summary className="section-title">{title}</summary>{children}</details>;
  return (
    <div>
      <div className="section-title" style={{ justifyContent: "space-between" }}><span>{title}</span>{right}</div>
      {children}
    </div>
  );
}
export function Bar({ value }: { value: number }) {
  return <div className="pbar" role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></div>;
}
const TONE: Record<string, "success" | "warn" | "error" | "neutral"> = {
  operativa: "success", operativo: "success", liberado: "success", terminada: "success", entregado: "success", completa: "success", pagada: "success", aplicado: "success", verificado: "success", conforme: "success", aceptada: "success", resuelta: "success", completado: "success", finalizado: "success", cerrada: "success", aprobada: "success",
  en_ejecucion: "neutral", planificada: "neutral", planificado: "neutral", inspeccion: "neutral", en_ruta: "neutral", en_transito: "neutral", emitida: "neutral", negociacion: "neutral", confirmado: "neutral", programada: "neutral", picking: "neutral", cargado: "neutral", en_inspeccion: "neutral", en_tratamiento: "warn",
  lista_decision: "warn", esperando: "warn", interrumpida: "warn", esperando_acreditacion: "warn", esperando_sanitaria: "warn", mantenimiento: "warn", pendiente: "warn", parcial: "warn", por_verificar: "warn", esperando_decision: "warn", en_destino: "warn", con_incidencia: "warn", retenido: "warn", activa: "warn", saldo_a_favor: "neutral", contraoferta: "success",
  averiada: "error", averiado: "error", rechazado: "error", rechazada: "error", vencida: "error", cancelada: "neutral", cancelado: "neutral", no_realizada: "error", fuera_servicio: "error",
};
export function label(v: string): string {
  const t = v.replace(/_/g, " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
}
export function St({ v, text }: { v: string; text?: string }) {
  return <span className={`badge ${TONE[v] ?? "neutral"}`}>{text ?? label(v)}</span>;
}
export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}
export function Table({ head, children, empty }: { head: string[]; children: ReactNode; empty?: string }) {
  const has = Array.isArray(children) ? children.length > 0 : !!children;
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{has ? children : <tr><td colSpan={head.length}><Empty>{empty ?? "Sin registros"}</Empty></td></tr>}</tbody>
      </table>
    </div>
  );
}
export function Brand({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="brand">
      <div className="brand-mark">GLORIA<span className="rose">✿</span></div>
      <span className="brand-divider" />
      <img className="bot-mark" src="/assets/logo-bot.svg" alt="" />
      <div><strong>{title}</strong><small>{sub}</small></div>
    </div>
  );
}
