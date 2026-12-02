import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BASE, BASE_EMAIL, err, expectNoLeak, http, login, TEST_PASSWORD, uniqueIp } from "./helpers/http";
import { api, makePhase2World, ownerDb, type Phase2World } from "./helpers/phase2";

// Fase 4.5, lote D, por HTTP real: senha temporaria com troca obrigatoria, link por e-mail (provedor falso) e "entrar como",
// somente leitura, com volta para a sessao do administrador.

let x: Phase2World;
let fake: Server;
let refuse = false;
const sent: { to: string[]; text: string }[] = [];

beforeAll(async () => {
  fake = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (!refuse) sent.push(JSON.parse(body));
      res.writeHead(refuse ? 500 : 200, { "content-type": "application/json" });
      res.end("{}");
    });
  });
  await new Promise<void>((r) => fake.listen(3190, "127.0.0.1", () => r()));
  x = await makePhase2World();
});
afterAll(() => new Promise<void>((r) => fake.close(() => r())));

const member = (userId: string, clientId = x.w.clientA) => `/api/admin/clients/${clientId}/members/${userId}`;
const userRow = (id: string) => ownerDb.user.findUniqueOrThrow({ where: { id } });

/** Pote de cookies como o do navegador: aplica os Set-Cookie na ordem; valor vazio ou Max-Age=0 apaga. */
function jar(cookie: string, setCookies: string[]): string {
  const map = new Map(cookie.split("; ").filter(Boolean).map((p) => [p.slice(0, p.indexOf("=")), p.slice(p.indexOf("=") + 1)]));
  for (const c of setCookies) {
    const pair = c.split(";")[0];
    const name = pair.slice(0, pair.indexOf("="));
    const value = pair.slice(pair.indexOf("=") + 1);
    if (!value || /max-age=0(;|$)/i.test(c)) map.delete(name);
    else map.set(name, value);
  }
  return [...map].map(([k, v]) => `${k}=${v}`).join("; ");
}

describe("quem pode", () => {
  it("STAFF e pessoas do cliente recebem 403, sem sessao 401, outro site 403, membro de outro cliente 404", async () => {
    for (const action of ["temp-password", "reset-link", "support"]) {
      const path = `${member(x.w.memberOwnerA)}/${action}`;
      for (const cookie of [x.cookie.staffA, x.cookie.ownerA, x.cookie.collabA, x.cookie.ownerB]) {
        expect([403, 404], action).toContain((await api(cookie).post(path, {})).status);
      }
      expect((await http(path, { method: "POST", body: {} })).status, action).toBe(401);
      expect((await http(path, { method: "POST", body: {}, cookie: x.cookie.admin, origin: "https://outro-site.example" })).status, action).toBe(403);
    }
    for (const action of ["temp-password", "support"]) {
      expect((await api(x.cookie.admin).post(`${member(x.w.memberOwnerB)}/${action}`, {})).status, action).toBe(404);
    }
    expect((await userRow(x.w.ownerA.id)).mustChangePassword).toBe(false);
    expect((await api(x.cookie.ownerA).post("/api/support/stop", {})).status).toBe(409);
    // As rotas do plugin continuam fechadas, ate para o ADMIN.
    expect((await api(x.cookie.admin).post("/api/auth/admin/impersonate-user", { userId: x.w.ownerA.id })).status).toBe(404);
  });
});

describe("senha temporaria", () => {
  it("so serve para criar a propria senha", async () => {
    const made = await api(x.cookie.admin).post(`${member(x.w.memberOwnerA)}/temp-password`, {});
    expect(made.status).toBe(200);
    const { password, loginUrl } = made.json as { password: string; loginUrl: string };
    expect(loginUrl).toBe(`${BASE}/login`);
    expect((await api(x.cookie.ownerA).get("/api/me/notifications")).status).toBe(401); // sessao antiga caiu
    await expect(login(x.w.ownerA.email, TEST_PASSWORD)).rejects.toThrow("401");

    const cookie = await login(x.w.ownerA.email, password);
    for (const r of [await api(cookie).get("/api/me/notifications"), await api(cookie).put("/api/me/theme", { theme: "DARK" }), await api(cookie).get("/api/portal/context")]) {
      expect(r.status).toBe(403);
      expect(err(r)?.code).toBe("PASSWORD_CHANGE_REQUIRED");
      expectNoLeak(r);
    }
    const portal = await http("/portal", { cookie });
    expect(portal.status === 307 || portal.text.includes("/change-password")).toBe(true);
    expect((await http("/change-password", { cookie })).text).toContain("Crie a sua senha");

    const change = (newPassword: string, c = cookie) => api(c).post("/api/auth/change-password", { currentPassword: password, newPassword, revokeOtherSessions: true });
    const same = await change(password);
    expect([same.status, err(same)?.code]).toEqual([422, "SAME_PASSWORD"]);
    expect((await userRow(x.w.ownerA.id)).mustChangePassword).toBe(true);

    const done = await change("minha-senha-nova-987654");
    expect(done.status).toBe(200);
    const fresh = jar(cookie, done.headers.getSetCookie());
    expect((await api(fresh).get("/api/me/notifications")).status).toBe(200);
    expect((await userRow(x.w.ownerA.id)).mustChangePassword).toBe(false);
    x.cookie.ownerA = fresh;
  });

  it("vencida nao deixa criar senha", async () => {
    const row = await ownerDb.clientMember.findFirstOrThrow({ where: { clientId: x.w.clientA, userId: x.w.collabA.id } });
    const { password } = (await api(x.cookie.admin).post(`${member(row.id)}/temp-password`, {})).json as { password: string };
    const cookie = await login(x.w.collabA.email, password);
    await ownerDb.user.update({ where: { id: x.w.collabA.id }, data: { tempPasswordExpiresAt: new Date(Date.now() - 1000) } });
    const r = await api(cookie).post("/api/auth/change-password", { currentPassword: password, newPassword: `${TEST_PASSWORD}-nova` });
    expect([r.status, err(r)?.code]).toEqual([403, "TEMP_PASSWORD_EXPIRED"]);
    expect((await http("/change-password", { cookie })).text).toContain("venceu");
  });
});

describe("entrar como a pessoa", () => {
  async function open(): Promise<string> {
    const r = await api(x.cookie.admin).post(`${member(x.w.memberOwnerB, x.w.clientB)}/support`, {});
    expect(r.status).toBe(200);
    return jar(x.cookie.admin, r.headers.getSetCookie());
  }

  it("ve o portal da pessoa, nao altera nada, e volta para a propria sessao", async () => {
    const before = (await userRow(x.w.ownerB.id)).lastLoginAt;
    const support = await open();
    expect((await api(support).get("/api/me/notifications")).status).toBe(200);
    const page = await http("/portal", { cookie: support });
    expect(page.status).toBe(200);
    expect(page.text).toContain("Modo suporte");

    const withoutAdminCookie = support.split("; ").filter((p) => !p.includes("admin_session")).join("; ");
    for (const cookie of [support, withoutAdminCookie]) {
      for (const r of [
        await api(cookie).put("/api/me/theme", { theme: "DARK" }),
        await api(cookie).patch("/api/me/profile", { name: "Outro Nome" }),
        await api(cookie).post("/api/auth/change-password", { currentPassword: TEST_PASSWORD, newPassword: "senha-trocada-pelo-suporte-1" }),
      ]) {
        expect([r.status, err(r)?.code]).toEqual([403, "SUPPORT_READ_ONLY"]);
      }
    }
    expect((await api(support).get("/api/admin/audit")).status).not.toBe(200);
    expect((await userRow(x.w.ownerB.id)).lastLoginAt).toEqual(before);
    await login(x.w.ownerB.email, TEST_PASSWORD, uniqueIp()); // a senha da pessoa nao mudou

    const stop = await api(support).post("/api/support/stop", {});
    expect(stop.status).toBe(200);
    expect((stop.json as { returnTo: string }).returnTo).toBe(`/admin/clients/${x.w.clientB}`);
    const back = jar(support, stop.headers.getSetCookie());
    expect((await api(back).get("/api/admin/audit")).status).toBe(200);
    expect((await api(support).get("/api/me/notifications")).status).toBe(401);
    const audit = await ownerDb.auditLog.findMany({ where: { clientId: x.w.clientB, action: { startsWith: "support." } } });
    expect(audit.map((a) => [a.action, a.actorId]).sort()).toEqual([["support.ended", x.w.admin.id], ["support.started", x.w.admin.id]]);
  });

  it("passa do prazo ou o administrador perde o papel: o acesso cai", async () => {
    const support = await open();
    const session = await ownerDb.session.findFirstOrThrow({ where: { userId: x.w.ownerB.id, impersonatedBy: x.w.admin.id }, orderBy: { createdAt: "desc" } });
    expect(session.activeClientId).toBe(x.w.clientB);
    await ownerDb.session.update({ where: { id: session.id }, data: { createdAt: new Date(Date.now() - 31 * 60_000) } });
    expect((await api(support).get("/api/me/notifications")).status).toBe(401);

    const again = await open();
    await ownerDb.user.update({ where: { id: x.w.admin.id }, data: { banned: true } });
    expect((await api(again).get("/api/me/notifications")).status).toBe(401);
    await ownerDb.user.update({ where: { id: x.w.admin.id }, data: { banned: false } });
  });
});

describe("link por e-mail", () => {
  it("sem e-mail configurado responde 503; com provedor, envia so para a pessoa; recusa do provedor vira erro", async () => {
    const path = `${member(x.w.memberOwnerB, x.w.clientB)}/reset-link`;
    const off = await api(x.cookie.admin).post(path, {});
    expect([off.status, err(off)?.code]).toEqual([503, "EMAIL_UNAVAILABLE"]);

    const ok = await api(x.cookie.admin, BASE_EMAIL).post(path, {});
    expect(ok.status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toEqual([x.w.ownerB.email]);
    expect(sent[0].text).toContain("/api/auth/reset-password/");
    expect(ok.text).not.toContain("reset-password/");

    refuse = true;
    const bad = await api(x.cookie.admin, BASE_EMAIL).post(path, {});
    expect([bad.status, err(bad)?.code]).toEqual([502, "EMAIL_NOT_SENT"]);
    expectNoLeak(bad);
  });
});
