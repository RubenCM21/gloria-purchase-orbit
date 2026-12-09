import { createFileRoute } from "@tanstack/react-router";
import { Finanzas } from "@/components/sie/modules/finanzas";

export const Route = createFileRoute("/interno/finanzas")({
  head: () => ({
    meta: [
      { title: "Finanzas · SIE Gloria" },
      { name: "description", content: "Finanzas del Sistema Integrado Empresarial de agentes de Gloria." },
      { property: "og:title", content: "Finanzas · SIE Gloria" },
      { property: "og:description", content: "Finanzas del Sistema Integrado Empresarial de agentes de Gloria." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Finanzas,
});
