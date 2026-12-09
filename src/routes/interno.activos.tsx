import { createFileRoute } from "@tanstack/react-router";
import { Activos } from "@/components/sie/modules/activos";

export const Route = createFileRoute("/interno/activos")({
  head: () => ({
    meta: [
      { title: "Activos y Mantenimiento · SIE Gloria" },
      { name: "description", content: "Activos y Mantenimiento del Sistema Integrado Empresarial de agentes de Gloria." },
      { property: "og:title", content: "Activos y Mantenimiento · SIE Gloria" },
      { property: "og:description", content: "Activos y Mantenimiento del Sistema Integrado Empresarial de agentes de Gloria." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Activos,
});
