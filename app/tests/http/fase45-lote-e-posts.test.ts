import { beforeAll, describe, expect, it } from "vitest";
import { civilDate } from "../integration/helpers/dates";
import { err, http } from "./helpers/http";
import { api, makePhase2World, type Phase2World } from "./helpers/phase2";

// Spec 0007 por HTTP real: so a agencia registra publicacao anterior ao portal.

let x: Phase2World;
beforeAll(async () => {
  x = await makePhase2World();
});

const path = (clientId: string) => `/api/admin/clients/${clientId}/published-posts`;
const body = () => ({ cycleId: x.a.cycleId, title: "Post anterior", publicationUrl: `https://www.instagram.com/p/ficticio${Date.now()}/`, publishedOn: civilDate(-30), format: "ARTE", channel: "INSTAGRAM" });

describe("registrar post ja publicado", () => {
  it("recusa sem sessao, outro site, pessoa do cliente, equipe de outro cliente, campo estranho e link ruim; a agencia registra", async () => {
    expect((await http(path(x.w.clientA), { method: "POST", body: body() })).status).toBe(401);
    expect((await http(path(x.w.clientA), { method: "POST", body: body(), cookie: x.cookie.admin, origin: "https://outro-site.example" })).status).toBe(403);
    for (const cookie of [x.cookie.ownerA, x.cookie.collabA]) expect([403, 404]).toContain((await api(cookie).post(path(x.w.clientA), body())).status);
    expect((await api(x.cookie.staffA).post(path(x.w.clientB), body())).status).toBe(404);
    expect((await api(x.cookie.admin).post(path(x.w.clientA), { ...body(), status: "APROVADO" })).status).toBe(422);
    expect(err(await api(x.cookie.admin).post(path(x.w.clientA), { ...body(), publicationUrl: "https://exemplo.com.br/p/x" }))?.code).toBe("PUBLICATION_URL_INVALID");
    const ok = await api(x.cookie.staffA).post(path(x.w.clientA), body());
    expect(ok.status).toBe(201);
    const { id } = ok.json as { id: string };
    const seen = await api(x.cookie.ownerA).get(`/api/portal/contents/${id}`);
    expect(seen.status).toBe(200);
    expect(seen.text).toContain('"registeredPublished":true');
  });
});

describe("remover registro", () => {
  it("so a agencia remove; sem sessao, outro site, pessoa do cliente, outro cliente e id invalido sao recusados", async () => {
    const created = await api(x.cookie.admin).post(path(x.w.clientA), { ...body(), publicationUrl: `https://www.instagram.com/p/ficticioremover${Date.now()}/` });
    expect(created.status).toBe(201);
    const { id } = created.json as { id: string };
    const remove = (clientId: string, contentId = id) => `${path(clientId)}/${contentId}/remove`;
    expect((await http(remove(x.w.clientA), { method: "POST", body: {} })).status).toBe(401);
    expect((await http(remove(x.w.clientA), { method: "POST", body: {}, cookie: x.cookie.admin, origin: "https://outro-site.example" })).status).toBe(403);
    for (const cookie of [x.cookie.ownerA, x.cookie.collabA]) expect([403, 404]).toContain((await api(cookie).post(remove(x.w.clientA), {})).status);
    expect((await api(x.cookie.admin).post(remove(x.w.clientB), {})).status).toBe(404);
    expect((await api(x.cookie.admin).post(remove(x.w.clientA, "nao-e-uuid"), {})).status).toBe(404);
    expect((await api(x.cookie.ownerA).get(`/api/portal/contents/${id}`)).status).toBe(200);
    expect((await api(x.cookie.staffA).post(remove(x.w.clientA), {})).status).toBe(200);
    expect((await api(x.cookie.ownerA).get(`/api/portal/contents/${id}`)).status).toBe(404);
    expect(err(await api(x.cookie.admin).post(remove(x.w.clientA), {}))?.code).toBe("ALREADY_REMOVED");
  });
});
