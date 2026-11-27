import { describe, expect, it } from "vitest";
import { digestEmail, notificationEmail } from "./templates";

describe("e-mail de aviso", () => {
  it("escapa HTML no titulo e no cliente e leva so titulo, cliente e link", () => {
    const m = notificationEmail({ title: "Nova <b>cobranca</b>", clientName: 'Loja "X" & Cia', url: "https://app.exemplo.com.br/portal/finance/1" });
    expect(m.html).not.toContain("<b>cobranca</b>");
    expect(m.html).toContain("&lt;b&gt;");
    expect(m.html).toContain("&amp; Cia");
    expect(m.text).toContain("https://app.exemplo.com.br/portal/finance/1");
    expect(m.subject).toBe("Nova <b>cobranca</b> - Nexo");
  });

  it("resumo: singular e plural, e conta o que nao coube na lista", () => {
    const um = digestEmail({ items: [{ title: "A", clientName: "C" }], more: 0, url: "https://x.test/" });
    expect(um.subject).toBe("1 aviso novo no Nexo");
    const varios = digestEmail({ items: [{ title: "A", clientName: "C" }, { title: "B", clientName: "C" }], more: 5, url: "https://x.test/" });
    expect(varios.subject).toBe("7 avisos novos no Nexo");
    expect(varios.text).toContain("e mais 5");
  });
});
