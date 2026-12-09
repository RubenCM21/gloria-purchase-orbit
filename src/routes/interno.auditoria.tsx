import { createFileRoute } from "@tanstack/react-router";
import { Auditoria } from "@/components/sie/modules/otros";

export const Route = createFileRoute("/interno/auditoria")({
  head: () => ({
    meta: [
      { title: "Historial y Auditoría · SIE Gloria" },
      { name: "description", content: "Historial y Auditoría del Sistema Integrado Empresarial de agentes de Gloria." },
      { property: "og:title", content: "Historial y Auditoría · SIE Gloria" },
      { property: "og:description", content: "Historial y Auditoría del Sistema Integrado Empresarial de agentes de Gloria." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Auditoria,
});
