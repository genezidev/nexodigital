import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invitationEmail, resetPasswordEmail } from "./templates";

const KEY = "re_TESTE_chave_ficticia_123456";
async function load() {
  return await import("./mailer");
}
const msg = { to: "pessoa@exemplo.test", subject: "Assunto", html: "<p>oi</p>", text: "oi" };
const saved = { ...process.env };

beforeEach(() => {
  vi.resetModules();
  process.env.DATABASE_URL = "postgresql://x";
  process.env.BETTER_AUTH_SECRET = "s".repeat(32);
  process.env.RESEND_API_KEY = KEY;
  process.env.EMAIL_FROM = "Nexo <no-reply@nexu.exemplo.test>";
  delete process.env.RESEND_API_URL;
});
afterEach(() => {
  process.env = { ...saved };
});

describe("sendEmail (Resend)", () => {
  it("envia POST para a API com chave no cabecalho e remetente configurado", async () => {
    const { sendEmail } = await load();
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    await sendEmail(msg, fetchMock as unknown as typeof fetch);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${KEY}`);
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({ from: "Nexo <no-reply@nexu.exemplo.test>", to: ["pessoa@exemplo.test"], subject: "Assunto" });
    expect(init.redirect).toBe("error");
  });

  it("resposta de erro do provedor vira EmailDeliveryError sem vazar chave nem destinatario", async () => {
    const { sendEmail, EmailDeliveryError } = await load();
    const fetchMock = vi.fn(async () => new Response("{}", { status: 403 }));
    const err = await sendEmail(msg, fetchMock as unknown as typeof fetch).catch((e) => e);
    expect(err).toBeInstanceOf(EmailDeliveryError);
    expect(err.status).toBe(403);
    expect(String(err.message)).not.toContain(KEY);
    expect(String(err.message)).not.toContain("pessoa@");
  });

  it("falha de rede vira EmailDeliveryError", async () => {
    const { sendEmail, EmailDeliveryError } = await load();
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNRESET com segredo");
    });
    const err = await sendEmail(msg, fetchMock as unknown as typeof fetch).catch((e) => e);
    expect(err).toBeInstanceOf(EmailDeliveryError);
    expect(String(err.message)).not.toContain("segredo");
  });

  it("sem chave configurada recusa sem chamar a rede", async () => {
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_FROM;
    const { sendEmail, EmailDeliveryError } = await load();
    const fetchMock = vi.fn();
    await expect(sendEmail(msg, fetchMock as unknown as typeof fetch)).rejects.toBeInstanceOf(EmailDeliveryError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("configuracao de e-mail", () => {
  it("chave sem remetente (ou o inverso) derruba a partida", async () => {
    const { getServerEnv } = await import("@/server/config/env");
    const base = { DATABASE_URL: "postgresql://x", BETTER_AUTH_SECRET: "s".repeat(32) } as unknown as NodeJS.ProcessEnv;
    expect(() => getServerEnv({ ...base, RESEND_API_KEY: KEY } as NodeJS.ProcessEnv)).toThrow(/EMAIL_FROM/);
    expect(() => getServerEnv({ ...base, EMAIL_FROM: "no-reply@nexu.exemplo.test" } as NodeJS.ProcessEnv)).toThrow(/EMAIL_FROM/);
    expect(() => getServerEnv({ ...base, RESEND_API_KEY: "qualquer", EMAIL_FROM: "no-reply@nexu.exemplo.test" } as NodeJS.ProcessEnv)).toThrow(/RESEND_API_KEY/);
    expect(() => getServerEnv({ ...base, RESEND_API_KEY: KEY, EMAIL_FROM: "no-reply@nexu.exemplo.test", RESEND_API_URL: "http://api.exemplo.test" } as NodeJS.ProcessEnv)).toThrow(/RESEND_API_URL/);
    expect(getServerEnv({ ...base, RESEND_API_KEY: KEY, EMAIL_FROM: "Nexo <no-reply@nexu.exemplo.test>" } as NodeJS.ProcessEnv).RESEND_API_URL).toBe("https://api.resend.com");
  });
});

describe("valores vazios", () => {
  it("chave e remetente vazios (copiados do .env.example) contam como ausentes", async () => {
    const { getServerEnv } = await import("@/server/config/env");
    const base = { DATABASE_URL: "postgresql://x", BETTER_AUTH_SECRET: "s".repeat(32) } as unknown as NodeJS.ProcessEnv;
    const e = getServerEnv({ ...base, RESEND_API_KEY: "", EMAIL_FROM: "", RESEND_API_URL: "" } as NodeJS.ProcessEnv);
    expect(e.RESEND_API_KEY).toBeUndefined();
    expect(e.EMAIL_FROM).toBeUndefined();
    expect(e.RESEND_API_URL).toBe("https://api.resend.com");
  });
});

describe("modelos", () => {
  it("escapam HTML em qualquer valor variavel e trazem o link em texto e HTML", () => {
    const url = 'https://app.exemplo.test/invite/abc"><script>x</script>';
    for (const m of [invitationEmail({ url, days: 7 }), resetPasswordEmail({ url })]) {
      expect(m.html).not.toContain("<script>");
      expect(m.html).toContain("&lt;script&gt;");
      expect(m.text).toContain(url);
    }
  });
});
