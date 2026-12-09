import { createFileRoute } from "@tanstack/react-router";
import { Abastecimiento } from "@/components/sie/modules/abastecimiento";

export const Route = createFileRoute("/interno/abastecimiento")({
  head: () => ({
    meta: [
      { title: "Abastecimiento y Compras · SIE Gloria" },
      { name: "description", content: "Abastecimiento y Compras del Sistema Integrado Empresarial de agentes de Gloria." },
      { property: "og:title", content: "Abastecimiento y Compras · SIE Gloria" },
      { property: "og:description", content: "Abastecimiento y Compras del Sistema Integrado Empresarial de agentes de Gloria." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Abastecimiento,
});
