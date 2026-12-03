import { describe, expect, it } from "vitest";
import { embedHeight, instagramEmbedUrl } from "./instagram";

const EMBED = "https://www.instagram.com/p/AbC_12-xyz/embed/captioned/";

describe("endereco da previa", () => {
  it("aceita post, Reel e formas com usuario, parametros e sem www", () => {
    expect(instagramEmbedUrl("https://www.instagram.com/p/AbC_12-xyz/?img_index=1")).toBe(EMBED);
    expect(instagramEmbedUrl("https://instagram.com/p/AbC_12-xyz")).toBe(EMBED);
    expect(instagramEmbedUrl("https://www.instagram.com/conta.ficticia/p/AbC_12-xyz/")).toBe(EMBED);
    expect(instagramEmbedUrl("https://www.instagram.com/reels/AbC_12-xyz/")).toBe("https://www.instagram.com/reel/AbC_12-xyz/embed/captioned/");
    expect(instagramEmbedUrl("https://www.instagram.com/tv/AbC_12-xyz/")).toBe("https://www.instagram.com/tv/AbC_12-xyz/embed/captioned/");
  });

  it("recusa perfil, story, outro site, imitacao de dominio, http, credencial, porta e texto solto", () => {
    for (const bad of [
      "https://www.instagram.com/conta.ficticia/",
      "https://www.instagram.com/stories/conta/123456789/",
      "https://exemplo.com.br/p/AbC_12-xyz/",
      "https://instagram.com.exemplo.com.br/p/AbC_12-xyz/",
      "https://evil.instagram.com/p/AbC_12-xyz/",
      "http://www.instagram.com/p/AbC_12-xyz/",
      "https://x:y@www.instagram.com/p/AbC_12-xyz/",
      "https://www.instagram.com:8443/p/AbC_12-xyz/",
      "https://www.instagram.com/p/ab/",
      "https://www.instagram.com/p/AbC%22onload/",
      "javascript:alert(1)",
      "texto",
      "",
      null,
    ])
      expect(instagramEmbedUrl(bad), String(bad)).toBeNull();
  });
});

describe("altura pedida pelo quadro", () => {
  const measure = (height: unknown) => JSON.stringify({ type: "MEASURE", details: { height } });
  it("so vale da origem do Instagram, no formato esperado e dentro dos limites", () => {
    expect(embedHeight("https://www.instagram.com", measure(900.4))).toBe(901);
    expect(embedHeight("https://www.instagram.com", measure(99999))).toBe(2400);
    expect(embedHeight("https://www.instagram.com", measure(1))).toBe(200);
    expect(embedHeight("https://exemplo.com.br", measure(900))).toBeNull();
    expect(embedHeight("https://www.instagram.com", measure("900"))).toBeNull();
    expect(embedHeight("https://www.instagram.com", "nao e json")).toBeNull();
    expect(embedHeight("https://www.instagram.com", { type: "MEASURE" })).toBeNull();
    expect(embedHeight("https://www.instagram.com", JSON.stringify({ type: "LOADING" }))).toBeNull();
  });
});
