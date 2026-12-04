import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { makeUser, ownerDb } from "../integration/helpers/world";
import { totp, wrongTotp } from "../integration/helpers/totp";
import { err, expectNoLeak, http, login, TEST_PASSWORD, uniqueIp, type Res } from "./helpers/http";

// Spec 0009 por HTTP real: ativar, entrar com codigo, recusas e limites, codigos de recuperacao, aparelho confiavel e
// desativar. O codigo e calculado como um aplicativo autenticador calcula.

let admin: { id: string; email: string };
let staff: { id: string; email: string };
let person: { id: string; email: string };
let cookie = "";
let otherCookie = "";
let secret = "";
let backup: string[] = [];
let password = TEST_PASSWORD;

function jar(current: string, res: Res): string {
  const map = new Map(current.split("; ").filter(Boolean).map((p) => [p.slice(0, p.indexOf("=")), p.slice(p.indexOf("=") + 1)]));
  for (const c of res.headers.getSetCookie()) {
    const pair = c.split(";")[0];
    const name = pair.slice(0, pair.indexOf("="));
    const value = pair.slice(pair.indexOf("=") + 1);
    if (!value || /max-age=0(;|$)/i.test(c)) map.delete(name);
    else map.set(name, value);
  }
  return [...map].map(([k, v]) => `${k}=${v}`).join("; ");
}

const post = (path: string, body: unknown, c = "", ip = uniqueIp()) => http(path, { method: "POST", body, cookie: c || undefined, ip });
const signIn = (c = "", ip = uniqueIp()) => post("/api/auth/sign-in/email", { email: admin.email, password }, c, ip);
const verify = (c: string, code: string, extra: Record<string, unknown> = {}) => post("/api/auth/two-factor/verify-totp", { code, ...extra }, c);
const verifyBackup = (c: string, code: string, extra: Record<string, unknown> = {}) => post("/api/auth/two-factor/verify-backup-code", { code, ...extra }, c);
const authCode = (r: Res) => (r.json as { code?: string } | null)?.code;
const inside = async (c: string) => (await http("/api/me/notifications", { cookie: c })).status;
const sessions = () => ownerDb.session.count({ where: { userId: admin.id } });
/** Esquece os codigos ja aceitos e as tentativas, para o proximo cenario nao depender do relogio. */
const forgetCodes = () => ownerDb.$executeRaw`DELETE FROM rate_limits WHERE key LIKE 'app:mfa-%'`;
const unlock = () => ownerDb.twoFactor.updateMany({ where: { userId: admin.id }, data: { failedVerificationCount: 0, lockedUntil: null } });

/** Senha certa: devolve os cookies do pedido de codigo. */
async function challenge(): Promise<string> {
  const r = await signIn();
  expect(r.status, r.text).toBe(200);
  expect(r.json).toMatchObject({ twoFactorRedirect: true });
  return jar("", r);
}

beforeAll(async () => {
  admin = await makeUser("ADMIN", "mfa-admin");
  staff = await makeUser("STAFF", "mfa-staff");
  person = await makeUser("USER", "mfa-pessoa");
  cookie = await login(admin.email);
  otherCookie = await login(admin.email);
});
beforeEach(async () => {
  await forgetCodes();
});

describe("quem pode", () => {
  it("equipe e cliente recebem 403, sem sessao 401, outro site 403; as rotas do plugin continuam fechadas", async () => {
    const others = [await login(staff.email), await login(person.email)];
    for (const action of ["setup", "confirm", "disable", "backup-codes"]) {
      const path = `/api/me/mfa/${action}`;
      for (const c of others) expect((await post(path, { password, code: "123456" }, c)).status, action).toBe(403);
      expect((await post(path, { password, code: "123456" })).status, action).toBe(401);
      expect((await http(path, { method: "POST", body: {}, cookie, origin: "https://outro-site.example" })).status, action).toBe(403);
    }
    for (const path of ["enable", "disable", "get-totp-uri", "generate-backup-codes", "send-otp", "verify-otp", "view-backup-codes"]) {
      expect((await post(`/api/auth/two-factor/${path}`, { password }, cookie)).status, path).toBe(404);
    }
    expect(await ownerDb.twoFactor.count({ where: { userId: { in: [admin.id, staff.id, person.id] } } })).toBe(0);
  });
});

describe("ativacao", () => {
  it("pede a senha, nao muda o login antes do codigo certo e entrega 10 codigos uma vez", async () => {
    const refused = await post("/api/me/mfa/setup", { password: `${TEST_PASSWORD}-errada` }, cookie);
    expect(refused.status).toBe(422);
    expect(err(refused)?.code).toBe("INVALID_PASSWORD");
    expectNoLeak(refused);

    const setup = await post("/api/me/mfa/setup", { password }, cookie);
    expect(setup.status, setup.text).toBe(200);
    const data = setup.json as { qr: string; secret: string; backupCodes?: string[] };
    expect(data.qr.startsWith("data:image/png;base64,")).toBe(true);
    expect(data.backupCodes).toBeUndefined();
    secret = data.secret;
    expect((await signIn()).json).not.toHaveProperty("twoFactorRedirect");

    expect(err(await post("/api/me/mfa/confirm", { code: wrongTotp(secret) }, cookie))?.code).toBe("INVALID_CODE");
    expect((await ownerDb.user.findUniqueOrThrow({ where: { id: admin.id } })).twoFactorEnabled).toBe(false);

    const done = await post("/api/me/mfa/confirm", { code: totp(secret) }, cookie);
    expect(done.status, done.text).toBe(200);
    backup = (done.json as { backupCodes: string[] }).backupCodes;
    expect(backup).toHaveLength(10);
    cookie = jar(cookie, done);
    expect(await inside(cookie)).toBe(200);
    expect(await inside(otherCookie)).toBe(401);
    expect(await sessions()).toBe(1);

    const row = await ownerDb.twoFactor.findUniqueOrThrow({ where: { userId: admin.id } });
    const stored = row.secret + row.backupCodes;
    expect(stored).not.toContain(secret);
    for (const code of backup) expect(stored).not.toContain(code);
    const audit = await ownerDb.auditLog.findMany({ where: { actorId: admin.id, action: "mfa.enabled" } });
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit)).not.toContain(secret);
  });
});

describe("entrar", () => {
  it("so a senha nao cria sessao nem marca o acesso; o codigo certo entra", async () => {
    await ownerDb.session.deleteMany({ where: { userId: admin.id } });
    await ownerDb.user.update({ where: { id: admin.id }, data: { lastLoginAt: null } });
    const ip = uniqueIp();
    const first = await signIn("", ip);
    expect(first.json).toMatchObject({ twoFactorRedirect: true });
    const pending = jar("", first);
    expect(pending).not.toContain("session_token");
    expect(await sessions()).toBe(0);
    expect(await inside(pending)).toBe(401);
    expect((await ownerDb.user.findUniqueOrThrow({ where: { id: admin.id } })).lastLoginAt).toBeNull();
    const known = () => ownerDb.rateLimit.count({ where: { key: { startsWith: "app:auth-ok:", endsWith: `:${ip}` } } });
    expect(await known()).toBe(0);

    const wrong = await verify(pending, wrongTotp(secret));
    expect(wrong.status).toBe(401);
    expect(authCode(wrong)).toBe("INVALID_CODE");

    const ok = await post("/api/auth/two-factor/verify-totp", { code: totp(secret), disableSession: true }, pending, ip);
    expect(ok.status, ok.text).toBe(200);
    expect(await inside(jar(pending, ok))).toBe(200);
    expect((await ownerDb.user.findUniqueOrThrow({ where: { id: admin.id } })).lastLoginAt).not.toBeNull();
    expect(await known()).toBe(1);
  });

  it("o mesmo codigo nao vale duas vezes", async () => {
    const code = totp(secret);
    expect((await verify(await challenge(), code)).status).toBe(200);
    const before = await sessions();
    const pending = await challenge();
    const again = await verify(pending, code);
    expect(again.status).toBe(401);
    expect(authCode(again)).toBe("CODE_ALREADY_USED");
    expect(again.headers.getSetCookie().join(";")).not.toContain("session_token");
    expect(await sessions()).toBe(before);
  });

  it("com sessao aberta a rota de login do codigo nao existe", async () => {
    const pending = await challenge();
    const session = jar(pending, await verify(pending, totp(secret)));
    expect((await verify(session, totp(secret, 1))).status).toBe(404);
    expect((await verifyBackup(session, backup[9])).status).toBe(404);
  });

  it("5 erros encerram o pedido; 10 seguidos travam a conta", async () => {
    await unlock();
    for (let round = 0; round < 2; round++) {
      const pending = await challenge();
      for (let i = 0; i < 5; i++) expect(authCode(await verify(pending, wrongTotp(secret)))).toBe("INVALID_CODE");
      if (round === 0) {
        const sixth = await verify(pending, totp(secret));
        expect(sixth.status).not.toBe(200);
        expect(["TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE", "INVALID_TWO_FACTOR_COOKIE"]).toContain(authCode(sixth));
      }
    }
    const locked = await verify(await challenge(), totp(secret));
    expect(locked.status).toBe(429);
    expect(authCode(locked)).toBe("ACCOUNT_TEMPORARILY_LOCKED");
    await unlock();
  });

  it("codigo de recuperacao entra uma vez, fica na auditoria e avisa no sino", async () => {
    const ok = await verifyBackup(await challenge(), backup[0]);
    expect(ok.status, ok.text).toBe(200);
    const again = await verifyBackup(await challenge(), backup[0]);
    expect(authCode(again)).toBe("INVALID_BACKUP_CODE");
    await unlock();
    expect(await ownerDb.auditLog.count({ where: { actorId: admin.id, action: "mfa.backup_code_used" } })).toBe(1);
    const alerts = await ownerDb.notification.findMany({ where: { userId: admin.id, type: "SECURITY_ALERT" } });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ clientId: null, href: "/admin/settings" });
    expect(await ownerDb.notification.count({ where: { userId: staff.id, type: "SECURITY_ALERT" } })).toBe(0);
    const bell = await http("/api/me/notifications", { cookie: jar("", ok) });
    expect(bell.text).toContain("Código de recuperação usado");
  });
});

describe("aparelho confiavel", () => {
  it("dispensa o codigo ate a troca de senha", async () => {
    const pending = await challenge();
    const ok = await verify(pending, totp(secret), { trustDevice: true });
    let device = jar(pending, ok);
    expect(device).toContain("trust_device");
    const trustOnly = (c: string) => c.split("; ").filter((p) => p.includes("trust_device")).join("; ");
    const direct = await signIn(trustOnly(device));
    expect(direct.json).not.toHaveProperty("twoFactorRedirect");
    device = jar(trustOnly(device), direct);
    expect(await inside(device)).toBe(200);

    const next = "senha-nova-de-teste-987654";
    const changed = await post("/api/auth/change-password", { currentPassword: password, newPassword: next, revokeOtherSessions: true }, device);
    expect(changed.status, changed.text).toBe(200);
    cookie = jar(device, changed);
    password = next;
    expect((await signIn(trustOnly(cookie))).json).toMatchObject({ twoFactorRedirect: true });
  });
});

describe("codigos novos e desativacao", () => {
  async function enter(): Promise<string> {
    const pending = await challenge();
    const ok = await verify(pending, totp(secret, -1));
    expect(ok.status, ok.text).toBe(200);
    await forgetCodes();
    return jar(pending, ok);
  }

  it("gerar de novo exige senha e codigo e anula os antigos", async () => {
    const c = await enter();
    expect(err(await post("/api/me/mfa/backup-codes", { password: `${TEST_PASSWORD}-errada`, code: totp(secret) }, c))?.code).toBe("INVALID_PASSWORD");
    expect(err(await post("/api/me/mfa/backup-codes", { password, code: backup[1] }, c))?.code).toBe("INVALID_CODE");
    const r = await post("/api/me/mfa/backup-codes", { password, code: totp(secret) }, c);
    expect(r.status, r.text).toBe(200);
    const fresh = (r.json as { backupCodes: string[] }).backupCodes;
    expect(fresh).toHaveLength(10);
    expect(authCode(await verifyBackup(await challenge(), backup[1]))).toBe("INVALID_BACKUP_CODE");
    await unlock();
    backup = fresh;
  });

  it("desativar exige senha e codigo; senha errada nao gasta o codigo de recuperacao", async () => {
    const c = await enter();
    expect(err(await post("/api/me/mfa/disable", { password: `${TEST_PASSWORD}-errada`, code: backup[0] }, c))?.code).toBe("INVALID_PASSWORD");
    expect(err(await post("/api/me/mfa/disable", { password, code: wrongTotp(secret) }, c))?.code).toBe("INVALID_CODE");
    const off = await post("/api/me/mfa/disable", { password, code: backup[0] }, c);
    expect(off.status, off.text).toBe(200);
    expect(await inside(jar(c, off))).toBe(200);
    expect(await ownerDb.twoFactor.count({ where: { userId: admin.id } })).toBe(0);
    expect(await ownerDb.verification.count({ where: { value: admin.id } })).toBe(0);
    expect((await signIn()).json).not.toHaveProperty("twoFactorRedirect");
    expect(await ownerDb.auditLog.count({ where: { actorId: admin.id, action: "mfa.disabled" } })).toBe(1);
  });

  it("as rotas do app limitam os erros por conta", async () => {
    const c = jar("", await signIn());
    let last = 0;
    for (let i = 0; i < 11; i++) last = (await post("/api/me/mfa/setup", { password: `${TEST_PASSWORD}-errada` }, c)).status;
    expect(last).toBe(429);
  });
});
