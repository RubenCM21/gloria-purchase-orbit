import { createFileRoute } from "@tanstack/react-router";
import { Configuracion } from "@/components/sie/modules/otros";

export const Route = createFileRoute("/interno/configuracion")({
  head: () => ({
    meta: [
      { title: "Configuración · SIE Gloria" },
      { name: "description", content: "Configuración del Sistema Integrado Empresarial de agentes de Gloria." },
      { property: "og:title", content: "Configuración · SIE Gloria" },
      { property: "og:description", content: "Configuración del Sistema Integrado Empresarial de agentes de Gloria." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Configuracion,
});
