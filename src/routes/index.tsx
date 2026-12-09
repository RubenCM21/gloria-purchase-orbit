import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { CLIENTS } from "@/lib/sie/master";
import { clientQuery } from "@/components/sie/data";
import { ClientPortal } from "@/components/sie/ClientPortal";

const search = z.object({ cliente: z.string().optional() });

export const Route = createFileRoute("/")({
  validateSearch: search,
  loaderDeps: ({ search }) => ({ cliente: search.cliente }),
  loader: ({ context, deps }) => {
    const id = CLIENTS.some((c) => c.id === deps.cliente) ? (deps.cliente as string) : "CLI-LA-001";
    return context.queryClient.ensureQueryData(clientQuery(id));
  },
  head: () => ({
    meta: [
      { title: "Portal del cliente · Agente Comercial Gloria" },
      { name: "description", content: "Chat comercial, catálogo, cotización, seguimiento de pedidos y pagos de Leche Gloria (prototipo académico)." },
      { property: "og:title", content: "Portal del cliente · Agente Comercial Gloria" },
      { property: "og:description", content: "Cotiza, negocia y sigue tus pedidos con el agente comercial de Gloria." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
  errorComponent: ({ error }) => <div className="empty">No se pudo cargar el portal: {error instanceof Error ? error.message : "error"}</div>,
  notFoundComponent: () => <div className="empty">No encontrado</div>,
});

function Index() {
  const { cliente } = Route.useSearch();
  const id = CLIENTS.some((c) => c.id === cliente) ? (cliente as string) : "CLI-LA-001";
  return <ClientPortal clientId={id} />;
}
