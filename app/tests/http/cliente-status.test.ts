import { beforeAll, describe, expect, it } from "vitest";
import { makeWorld, ownerDb, type World } from "../integration/helpers/world";
import { http, login } from "./helpers/http";

// D-0028: suspender, arquivar e reativar cliente por HTTP real. Nada e apagado; so ADMIN; o acesso do cliente cai e volta.

let w: World;
const cookie: Record<string, string> = {};

beforeAll(async () => {
  w = await makeWorld();
  for (const [k, u] of Object.entries({ admin: w.admin, ownerA: w.ownerA, collabA: w.collabA, staffA: w.staffAssignedA, ownerB: w.ownerB })) cookie[k] = await login(u.email);
});

const set = (who: string, clientId: string, body: unknown) => http(`/api/admin/clients/${clientId}`, { method: "PATCH", cookie: cookie[who], body });
const status = async (id: string) => (await ownerDb.client.findUniqueOrThrow({ where: { id }, select: { status: true } })).status;

describe("estado do cliente (D-0028)", () => {
  it("so o ADMIN muda o estado; dono, colaborador e STAFF recebem recusa e nada muda", async () => {
    for (const who of ["ownerA", "collabA", "staffA", "ownerB"]) {
      const r = await set(who, w.clientA, { status: "ARCHIVED" });
      expect(r.status, who).toBeGreaterThanOrEqual(403);
      expect(r.status, who).toBeLessThan(500);
    }
    expect(await status(w.clientA)).toBe("ACTIVE");
    expect((await http(`/api/admin/clients/${w.clientA}`, { method: "PATCH", body: { status: "ARCHIVED" } })).status).toBe(401);
  });

  it("suspender derruba o acesso do cliente na hora, arquivar tambem, e reativar devolve; o historico fica", async () => {
    const membersBefore = await ownerDb.clientMember.count({ where: { clientId: w.clientB } });
    expect((await http("/api/portal/plan", { cookie: cookie.ownerB })).status).toBe(200);

    expect((await set("admin", w.clientB, { status: "SUSPENDED" })).status).toBe(200);
    expect(await status(w.clientB)).toBe("SUSPENDED");
    expect((await http("/api/portal/plan", { cookie: cookie.ownerB })).status).toBeGreaterThanOrEqual(403);

    expect((await set("admin", w.clientB, { status: "ARCHIVED" })).status).toBe(200);
    expect((await http("/api/portal/plan", { cookie: cookie.ownerB })).status).toBeGreaterThanOrEqual(403);
    // O ADMIN continua enxergando o cliente arquivado (precisa dele para reativar).
    expect((await http(`/api/admin/clients/${w.clientB}`, { cookie: cookie.admin })).status).toBe(200);

    expect((await set("admin", w.clientB, { status: "ACTIVE" })).status).toBe(200);
    expect((await http("/api/portal/plan", { cookie: cookie.ownerB })).status).toBe(200);
    expect(await ownerDb.clientMember.count({ where: { clientId: w.clientB } })).toBe(membersBefore);

    const logs = await ownerDb.auditLog.findMany({ where: { action: "client.status_changed", entityId: w.clientB }, orderBy: { createdAt: "asc" } });
    expect(logs.map((l) => (l.diff as { to: string }).to)).toEqual(["SUSPENDED", "ARCHIVED", "ACTIVE"]);
    expect(logs.every((l) => l.actorId === w.admin.id && l.clientId === w.clientB)).toBe(true);
  });

  it("mesmo estado: 409 sem auditoria nova; cliente inexistente: 404; corpo invalido ou com campo extra: 422", async () => {
    const before = await ownerDb.auditLog.count({ where: { action: "client.status_changed", entityId: w.clientA } });
    expect((await set("admin", w.clientA, { status: "ACTIVE" })).status).toBe(409);
    expect(await ownerDb.auditLog.count({ where: { action: "client.status_changed", entityId: w.clientA } })).toBe(before);
    expect((await set("admin", "00000000-0000-4000-8000-000000000000", { status: "ARCHIVED" })).status).toBe(404);
    for (const body of [{ status: "APAGADO" }, {}, { status: "ARCHIVED", name: "Outro" }, { status: "ARCHIVED", id: w.clientB }]) {
      expect((await set("admin", w.clientA, body)).status, JSON.stringify(body)).toBe(422);
    }
    expect(await status(w.clientA)).toBe("ACTIVE");
  });

  it("nenhum caminho apaga cliente: a linha continua existindo depois de arquivar", async () => {
    expect((await set("admin", w.clientA, { status: "ARCHIVED" })).status).toBe(200);
    expect(await ownerDb.client.count({ where: { id: w.clientA } })).toBe(1);
    expect((await set("admin", w.clientA, { status: "ACTIVE" })).status).toBe(200);
  });
});
