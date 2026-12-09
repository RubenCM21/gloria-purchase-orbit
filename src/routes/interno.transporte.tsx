import { createFileRoute } from "@tanstack/react-router";
import { Transporte } from "@/components/sie/modules/transporte";

export const Route = createFileRoute("/interno/transporte")({
  head: () => ({
    meta: [
      { title: "Transporte · SIE Gloria" },
      { name: "description", content: "Transporte del Sistema Integrado Empresarial de agentes de Gloria." },
      { property: "og:title", content: "Transporte · SIE Gloria" },
      { property: "og:description", content: "Transporte del Sistema Integrado Empresarial de agentes de Gloria." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Transporte,
});
