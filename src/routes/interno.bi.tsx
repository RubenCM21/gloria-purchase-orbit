import { createFileRoute } from "@tanstack/react-router";
import { BI } from "@/components/sie/modules/otros";

export const Route = createFileRoute("/interno/bi")({
  head: () => ({
    meta: [
      { title: "Inteligencia Empresarial · SIE Gloria" },
      { name: "description", content: "Inteligencia Empresarial del Sistema Integrado Empresarial de agentes de Gloria." },
      { property: "og:title", content: "Inteligencia Empresarial · SIE Gloria" },
      { property: "og:description", content: "Inteligencia Empresarial del Sistema Integrado Empresarial de agentes de Gloria." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: BI,
});
