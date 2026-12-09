import { createFileRoute } from "@tanstack/react-router";
import { Comercial } from "@/components/sie/modules/comercial";

export const Route = createFileRoute("/interno/comercial")({
  head: () => ({
    meta: [
      { title: "Comercial · SIE Gloria" },
      { name: "description", content: "Comercial del Sistema Integrado Empresarial de agentes de Gloria." },
      { property: "og:title", content: "Comercial · SIE Gloria" },
      { property: "og:description", content: "Comercial del Sistema Integrado Empresarial de agentes de Gloria." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Comercial,
});
