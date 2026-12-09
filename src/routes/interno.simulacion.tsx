import { createFileRoute } from "@tanstack/react-router";
import { Simulacion } from "@/components/sie/modules/otros";

export const Route = createFileRoute("/interno/simulacion")({
  head: () => ({
    meta: [
      { title: "Centro de Simulación · SIE Gloria" },
      { name: "description", content: "Centro de Simulación del Sistema Integrado Empresarial de agentes de Gloria." },
      { property: "og:title", content: "Centro de Simulación · SIE Gloria" },
      { property: "og:description", content: "Centro de Simulación del Sistema Integrado Empresarial de agentes de Gloria." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Simulacion,
});
