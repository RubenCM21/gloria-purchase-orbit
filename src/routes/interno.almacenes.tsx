import { createFileRoute } from "@tanstack/react-router";
import { Almacenes } from "@/components/sie/modules/almacenes";

export const Route = createFileRoute("/interno/almacenes")({
  head: () => ({
    meta: [
      { title: "Almacenes · SIE Gloria" },
      { name: "description", content: "Almacenes del Sistema Integrado Empresarial de agentes de Gloria." },
      { property: "og:title", content: "Almacenes · SIE Gloria" },
      { property: "og:description", content: "Almacenes del Sistema Integrado Empresarial de agentes de Gloria." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Almacenes,
});
