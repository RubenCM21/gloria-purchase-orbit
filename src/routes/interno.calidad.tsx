import { createFileRoute } from "@tanstack/react-router";
import { Calidad } from "@/components/sie/modules/calidad";

export const Route = createFileRoute("/interno/calidad")({
  head: () => ({
    meta: [
      { title: "Calidad · SIE Gloria" },
      { name: "description", content: "Calidad del Sistema Integrado Empresarial de agentes de Gloria." },
      { property: "og:title", content: "Calidad · SIE Gloria" },
      { property: "og:description", content: "Calidad del Sistema Integrado Empresarial de agentes de Gloria." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Calidad,
});
