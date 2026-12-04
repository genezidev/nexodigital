import { beforeAll, describe, expect, it } from "vitest";
import { createAuth } from "@/server/auth/auth";
import { withSystem } from "@/server/db/scope";
import { systemContextForAdmin } from "@/server/authorization/context";
import { removerSegundoFator } from "../../scripts/mfa-emergencia.mjs";
import { totp } from "./helpers/totp";
import { appDb, makeUser, makeWorld, ownerDb, TEST_PASSWORD, type World } from "./helpers/world";

// Spec 0009 contra o banco real: redefinir a senha nao desliga o segundo fator, o aviso sem cliente e so do sistema para
// ADMIN, e o comando de emergencia.

let w: World;
let admin: { id: string; email: string };
let resetToken = "";
let secret = "";

const auth = createAuth(appDb, {
  secret: "segredo-de-teste-com-mais-de-32-caracteres-aaaa",
  baseURL: "http://localhost:3000",
  sendResetPassword: async ({ token }) => {
    resetToken = token;
  },
});

async function enable(user: { id: string; email: string }, password = TEST_PASSWORD) {
  const signed = await auth.api.signInEmail({ body: { email: user.email, password }, asResponse: true });
  const cookie = signed.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const headers = new Headers({ cookie, origin: "http://localhost:3000" });
  const setup = (await auth.api.enableTwoFactor({ body: { password }, headers })) as { totpURI: string };
  secret = new URL(setup.totpURI).searchParams.get("secret")!;
  await auth.api.verifyTOTP({ body: { code: totp(secret) }, headers });
}

const env = { DATABASE_MIGRATE_URL: process.env.TEST_DATABASE_MIGRATE_URL! } as unknown as NodeJS.ProcessEnv;
const emergency = (email: string) => removerSegundoFator(["--ambiente=test", "--confirmo=test", `--email=${email}`], env);

beforeAll(async () => {
  w = await makeWorld();
  admin = await makeUser("ADMIN", "mfa-banco");
  await enable(admin);
});

describe("redefinicao de senha", () => {
  it("continua funcionando, derruba o que estava pendente e nao desliga o segundo fator", async () => {
    await ownerDb.verification.create({ data: { identifier: "trust-device-ficticio", value: admin.id, expiresAt: new Date(Date.now() + 3600_000) } });
    await auth.api.requestPasswordReset({ body: { email: admin.email, redirectTo: "/reset-password" } });
    const next = "senha-redefinida-de-teste-1";
    await auth.api.resetPassword({ body: { token: resetToken, newPassword: next } });
    expect(await ownerDb.verification.count({ where: { value: admin.id } })).toBe(0);
    const again = (await auth.api.signInEmail({ body: { email: admin.email, password: next } })) as unknown as { twoFactorRedirect?: boolean };
    expect(again.twoFactorRedirect).toBe(true);
    expect((await ownerDb.user.findUniqueOrThrow({ where: { id: admin.id } })).twoFactorEnabled).toBe(true);
  });
});

describe("aviso de seguranca", () => {
  const row = (userId: string, clientId: string | null, type = "SECURITY_ALERT") => ({ userId, clientId, clientName: "Segurança", type, title: "Aviso", href: "/admin/settings" });

  it("sem cliente so o sistema cria, so para ADMIN e so esse tipo", async () => {
    const sys = await systemContextForAdmin(appDb, w.admin.id);
    await withSystem(appDb, sys, (tx) => tx.notification.createMany({ data: [row(w.admin.id, null)] }));
    await expect(appDb.notification.createMany({ data: [row(w.admin.id, null)] })).rejects.toThrow();
    await expect(withSystem(appDb, sys, (tx) => tx.notification.createMany({ data: [row(w.ownerA.id, null)] }))).rejects.toThrow();
    await expect(ownerDb.notification.createMany({ data: [row(w.admin.id, w.clientA)] })).rejects.toThrow();
    await expect(ownerDb.notification.createMany({ data: [row(w.admin.id, null, "COMMENT_ADDED")] })).rejects.toThrow();
  });
});

describe("comando de emergencia", () => {
  it("recusa quem nao e administrador, sem confirmacao e fora do ambiente declarado", async () => {
    await expect(emergency(w.ownerA.email)).rejects.toThrow(/Nao ha administrador/);
    await expect(removerSegundoFator(["--ambiente=test", `--email=${admin.email}`], env)).rejects.toThrow(/Confirme/);
    await expect(removerSegundoFator(["--ambiente=producao", "--confirmo=producao", `--email=${admin.email}`], env)).rejects.toThrow(/Recusado/);
    await expect(emergency(w.admin.email)).rejects.toThrow(/nao tem segundo fator/);
    expect(await ownerDb.twoFactor.count({ where: { userId: admin.id } })).toBe(1);
  });

  it("remove o segundo fator, derruba as sessoes, registra e avisa; a senha continua", async () => {
    await ownerDb.session.create({ data: { userId: admin.id, token: `ficticia-${admin.id}`, expiresAt: new Date(Date.now() + 3600_000) } });
    const out = await emergency(admin.email.toUpperCase());
    expect(out).toContain("Segundo fator removido");
    expect(out).not.toContain(secret);
    expect(await ownerDb.twoFactor.count({ where: { userId: admin.id } })).toBe(0);
    expect(await ownerDb.session.count({ where: { userId: admin.id } })).toBe(0);
    expect((await ownerDb.user.findUniqueOrThrow({ where: { id: admin.id } })).twoFactorEnabled).toBe(false);
    expect(await ownerDb.auditLog.count({ where: { entityId: admin.id, action: "mfa.emergency_reset" } })).toBe(1);
    expect(await ownerDb.notification.count({ where: { userId: w.admin.id, type: "SECURITY_ALERT", title: { contains: "emergência" } } })).toBeGreaterThan(0);
    const entered = (await auth.api.signInEmail({ body: { email: admin.email, password: "senha-redefinida-de-teste-1" } })) as unknown as { twoFactorRedirect?: boolean };
    expect(entered.twoFactorRedirect).toBeUndefined();
  });
});
