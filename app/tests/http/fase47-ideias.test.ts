import { beforeAll, describe, expect, it } from "vitest";
import { http } from "./helpers/http";
import { makePhase2World, ownerDb, type Phase2World } from "./helpers/phase2";

// Banco de ideias (spec 0012, entrega D) por HTTP real: quem cadastra, edita, marca e exclui, e o isolamento entre clientes.

let x: Phase2World;
beforeAll(async () => {
  x = await makePhase2World();
});

const admin = () => `/api/admin/clients/${x.w.clientA}/ideas`;
const link = (code: string) => `https://www.instagram.com/p/${code}/?igsh=abc`;
const create = (path: string, cookie: string, code: string, extra: object = {}) => http(path, { method: "POST", cookie, body: { url: link(code), title: `Ideia ${code}`, format: "CARROSSEL", ...extra } });
const idOf = (r: { json: unknown }) => (r.json as { id: string }).id;

describe("banco de ideias", () => {
  it("guarda o link limpo, recusa repetido, link de fora e campo desconhecido", async () => {
    const r = await create("/api/portal/ideas", x.cookie.collabA, "colab00001");
    expect(r.status).toBe(201);
    const row = await ownerDb.contentIdea.findUniqueOrThrow({ where: { id: idOf(r) } });
    expect(row).toMatchObject({ url: "https://www.instagram.com/p/colab00001/", createdBySide: "CLIENT", clientId: x.w.clientA, usedAt: null });
    expect((await create(admin(), x.cookie.admin, "colab00001")).status).toBe(409);
    expect((await create(admin(), x.cookie.admin, "x", { url: "https://exemplo.com/p/abcdef/" })).status).toBeGreaterThanOrEqual(400);
    expect((await create(admin(), x.cookie.admin, "campo00001", { usedAt: new Date().toISOString() })).status).toBe(422);
  });

  it("o cliente so mexe na propria e enquanto nao usada; so a agencia marca", async () => {
    const own = idOf(await create("/api/portal/ideas", x.cookie.collabA, "propria001"));
    const agency = idOf(await create(admin(), x.cookie.admin, "agencia001"));
    const body = { url: link("propria001"), title: "Novo titulo", format: "REEL" };
    expect((await http(`/api/portal/ideas/${own}`, { method: "PATCH", cookie: x.cookie.collabA, body })).status).toBe(200);
    expect((await http(`/api/portal/ideas/${agency}`, { method: "DELETE", cookie: x.cookie.collabA })).status).toBe(403);
    expect((await http(`${admin()}/${own}/used`, { method: "POST", cookie: x.cookie.collabA, body: { used: true } })).status).toBeGreaterThanOrEqual(403);
    expect((await http(`${admin()}/${own}/used`, { method: "POST", cookie: x.cookie.admin, body: { used: true, contentId: x.a.contentShared } })).status).toBe(200);
    expect((await http(`/api/portal/ideas/${own}`, { method: "DELETE", cookie: x.cookie.collabA })).status).toBe(403);
    expect((await http(`${admin()}/${own}`, { method: "DELETE", cookie: x.cookie.admin })).status).toBe(200);
    expect(await ownerDb.contentIdea.count({ where: { id: own } })).toBe(0);
  });

  it("outro cliente nao alcanca a ideia; a tela mostra so as proprias", async () => {
    const id = idOf(await create(admin(), x.cookie.admin, "somentea01"));
    expect((await http(`/api/portal/ideas/${id}`, { method: "DELETE", cookie: x.cookie.ownerB })).status).toBe(404);
    expect((await http("/portal/ideas", { cookie: x.cookie.ownerA })).text).toContain("Ideia somentea01");
    expect((await http("/portal/ideas", { cookie: x.cookie.ownerB })).text).not.toContain("Ideia somentea01");
  });
});
