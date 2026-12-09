import { createFileRoute } from "@tanstack/react-router";
import { Planeamiento } from "@/components/sie/modules/planeamiento";

export const Route = createFileRoute("/interno/planeamiento")({
  head: () => ({
    meta: [
      { title: "Planeamiento · SIE Gloria" },
      { name: "description", content: "Planeamiento del Sistema Integrado Empresarial de agentes de Gloria." },
      { property: "og:title", content: "Planeamiento · SIE Gloria" },
      { property: "og:description", content: "Planeamiento del Sistema Integrado Empresarial de agentes de Gloria." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Planeamiento,
});
