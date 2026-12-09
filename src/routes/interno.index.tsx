import { createFileRoute } from "@tanstack/react-router";
import { Torre } from "@/components/sie/modules/torre";

export const Route = createFileRoute("/interno/")({
  head: () => ({
    meta: [
      { title: "Torre de Control · SIE Gloria" },
      { name: "description", content: "Torre de Control del Sistema Integrado Empresarial de agentes de Gloria." },
      { property: "og:title", content: "Torre de Control · SIE Gloria" },
      { property: "og:description", content: "Torre de Control del Sistema Integrado Empresarial de agentes de Gloria." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Torre,
});
