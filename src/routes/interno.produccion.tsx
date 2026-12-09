import { createFileRoute } from "@tanstack/react-router";
import { Produccion } from "@/components/sie/modules/produccion";

export const Route = createFileRoute("/interno/produccion")({
  head: () => ({
    meta: [
      { title: "Producción · SIE Gloria" },
      { name: "description", content: "Producción del Sistema Integrado Empresarial de agentes de Gloria." },
      { property: "og:title", content: "Producción · SIE Gloria" },
      { property: "og:description", content: "Producción del Sistema Integrado Empresarial de agentes de Gloria." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Produccion,
});
