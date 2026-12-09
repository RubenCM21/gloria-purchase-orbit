import { Outlet, createFileRoute, type ErrorComponentProps, useRouter } from "@tanstack/react-router";
import { internalQuery } from "@/components/sie/data";
import { InternalShell } from "@/components/sie/InternalShell";

export const Route = createFileRoute("/interno")({
  loader: ({ context }) => context.queryClient.ensureQueryData(internalQuery),
  head: () => ({
    meta: [
      { title: "Portal interno · SIE Gloria" },
      { name: "description", content: "Torre de control y módulos empresariales del Sistema Integrado de agentes de Gloria." },
      { property: "og:title", content: "Portal interno · SIE Gloria" },
      { property: "og:description", content: "Orquestador, planeamiento, producción, calidad, almacenes, transporte y finanzas." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => <InternalShell><Outlet /></InternalShell>,
  errorComponent: ErrorView,
  notFoundComponent: () => <div className="empty">Módulo no encontrado</div>,
});
function ErrorView({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  return <div className="empty">No se pudo cargar el portal interno. <button className="btn sm" onClick={() => { void router.invalidate(); reset(); }}>Reintentar</button><div className="footnote">{error instanceof Error ? error.message : ""}</div></div>;
}
