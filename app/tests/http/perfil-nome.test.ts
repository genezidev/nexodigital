import { beforeAll, describe, expect, it } from "vitest";
import { makeWorld, ownerDb, type World } from "../integration/helpers/world";
import { err, http, login } from "./helpers/http";

// D-0028: a pessoa troca o PROPRIO nome por HTTP real. Sem id, e-mail ou papel no corpo; so a sessao decide quem.

let w: World;
const cookie: Record<string, string> = {};

beforeAll(async () => {
  w = await makeWorld();
  for (const [k, u] of Object.entries({ admin: w.admin, ownerA: w.ownerA, collabA: w.collabA, ownerB: w.ownerB })) cookie[k] = await login(u.email);
});

const patch = (who: string, body: unknown) => http("/api/me/profile", { method: "PATCH", cookie: cookie[who], body });
const row = (id: string) => ownerDb.user.findUniqueOrThrow({ where: { id }, select: { name: true, email: true, role: true } });

describe("troca do proprio nome (D-0028)", () => {
  it("admin, dono e colaborador trocam o proprio nome e a auditoria guarda antes e depois", async () => {
    for (const [who, u] of [["admin", w.admin], ["ownerA", w.ownerA], ["collabA", w.collabA]] as const) {
      const before = await row(u.id);
      const novo = `Nome Novo ${who}`;
      const r = await patch(who, { name: `  ${novo}  ` });
      expect(r.status, who).toBe(200);
      expect((r.json as { name: string }).name).toBe(novo);
      const after = await row(u.id);
      expect(after.name).toBe(novo);
      expect(after.email).toBe(before.email);
      expect(after.role).toBe(before.role);
      const log = await ownerDb.auditLog.findFirst({ where: { action: "user.name_changed", entityId: u.id }, orderBy: { createdAt: "desc" } });
      expect(log?.actorId).toBe(u.id);
      expect(log?.diff).toMatchObject({ from: before.name, to: novo });
    }
  });

  it("nome igual ao atual nao gera auditoria nova", async () => {
    const before = await ownerDb.auditLog.count({ where: { action: "user.name_changed", entityId: w.ownerB.id } });
    expect((await patch("ownerB", { name: "Dono B Estavel" })).status).toBe(200);
    expect((await patch("ownerB", { name: "Dono B Estavel" })).status).toBe(200);
    expect(await ownerDb.auditLog.count({ where: { action: "user.name_changed", entityId: w.ownerB.id } })).toBe(before + 1);
  });

  it("nao aceita id, e-mail, papel nem outro campo no corpo (nunca muda outra pessoa)", async () => {
    const outro = await row(w.ownerA.id);
    for (const extra of [{ userId: w.ownerA.id }, { id: w.ownerA.id }, { email: "invasor@exemplo.test" }, { role: "ADMIN" }, { themePreference: "DARK" }]) {
      const r = await patch("collabA", { name: "Tentativa Invasora", ...extra });
      expect(r.status, JSON.stringify(extra)).toBe(422);
    }
    const depois = await row(w.ownerA.id);
    expect(depois).toEqual(outro);
    expect((await row(w.collabA.id)).name).not.toBe("Tentativa Invasora");
  });

  it("recusa nome curto, longo, vazio, com caracter de controle ou de inversao de texto", async () => {
    for (const name of ["A", "", " ", "x".repeat(121), "Nome\u0000Oculto", "Nome‮Invertido", "Nome\nQuebrado"]) {
      expect((await patch("collabA", { name })).status, JSON.stringify(name)).toBe(422);
    }
  });

  it("sem sessao: 401; outra origem (CSRF): recusado; corpo que nao e JSON: erro uniforme", async () => {
    expect((await http("/api/me/profile", { method: "PATCH", body: { name: "Sem Sessao" } })).status).toBe(401);
    const csrf = await http("/api/me/profile", { method: "PATCH", cookie: cookie.collabA, origin: "https://outro-site.example", body: { name: "Via Outro Site" } });
    expect(csrf.status).toBeGreaterThanOrEqual(400);
    expect((await row(w.collabA.id)).name).not.toBe("Via Outro Site");
    const bad = await http("/api/me/profile", { method: "PATCH", cookie: cookie.collabA, rawBody: "nao-json", contentType: "application/json" });
    expect(bad.status).toBe(400);
    err(bad);
  });
});
