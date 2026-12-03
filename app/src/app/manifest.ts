import type { MetadataRoute } from "next";

// Manifesto do aplicativo instalavel (fase 4.5, lote E). E publico (o navegador o busca sem sessao): so nome, cores e icones.
// Sem service worker e sem cache offline de proposito: as telas sao privadas e nao podem ficar guardadas no aparelho.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Nexo Digital",
    short_name: "Nexo",
    description: "Portal privado de gestão de marketing digital para agência e clientes.",
    lang: "pt-BR",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#0B1220",
    theme_color: "#0B1220",
    icons: [
      { src: "/pwa/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/pwa/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/pwa/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
