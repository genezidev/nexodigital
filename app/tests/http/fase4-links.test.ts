import { beforeAll, describe, expect, it } from "vitest";
import { http } from "./helpers/http";
import { api, makePhase2World, type Phase2World } from "./helpers/phase2";

// Central de links por HTTP real (app compilado): papeis, corpo fechado, destino so https, numero so publicado para o cliente,
// canal de outro cliente recusado (IDOR) e CSRF.

let x: Phase2World;
let admin: ReturnType<typeof api>;
let staff: ReturnType<typeof api>;
let owner: ReturnType<typeof api>;
let pageId: string;
let pageIdB: string;
const A = () => `/api/admin/clients/${x.w.clientA}/links`;

beforeAll(async () => {
  x = await makePhase2World();
  admin = api(x.cookie.admin);
  staff = api(x.cookie.staffA);
  owner = api(x.cookie.ownerA);
  const p = await admin.post(`${A()}/pages`, { title: "Bio HTTP", url: "https://links.exemplo.com.br/http" });
  expect(p.status).toBe(201);
  pageId = (p.json as { id: string }).id;
  pageIdB = ((await admin.post(`/api/admin/clients/${x.w.clientB}/links/pages`, { title: "Bio B", url: "https://links.exemplo.com.br/b" })).json as { id: string }).id;
});

const metric = (extra: Record<string, unknown> = {}) => ({ pageId, buttonId: null, metricKey: "VISITAS", periodStart: "2026-10-01", periodEnd: "2026-10-31", value: 800, source: "Painel da ferramenta de links", ...extra });

describe("cadastro e papeis", () => {
  it("STAFF atribuido cadastra e registra; dono nao escreve; sem sessao 401; corpo fechado e dados invalidos recusados", async () => {
    expect((await staff.post(`${A()}/buttons`, { pageId, label: "WhatsApp", destinationUrl: "https://wa.me/5582999999999", utmSource: "instagram" })).status).toBe(201);
    expect((await staff.post(`${A()}/metrics`, metric())).status).toBe(201);
    expect((await owner.post(`${A()}/pages`, { title: "x", url: "https://exemplo.com.br" })).status).toBe(403);
    expect((await owner.post(`${A()}/metrics`, metric({ value: 1 }))).status).toBe(403);
    expect((await http(`${A()}/metrics`, { method: "POST", body: metric() })).status).toBe(401);
    for (const [path, body] of [
      ["pages", { title: "x", url: "http://inseguro.example" }],
      ["pages", { title: "x", url: "https://exemplo.com.br/y", clientId: x.w.clientB }],
      ["buttons", { pageId, label: "Z", destinationUrl: "javascript:alert(1)" }],
      ["buttons", { pageId, label: "Z2", destinationUrl: "https://exemplo.com.br", utmSource: "a b&c" }],
      ["metrics", metric({ value: -1 })],
      ["metrics", metric({ value: 1.5 })],
      ["metrics", metric({ periodStart: "2026-02-31" })],
      ["metrics", metric({ periodStart: "" })],
      ["metrics", metric({ periodEnd: "nao e data" })],
      ["metrics", metric({ metricKey: "LEADS" })],
      ["metrics", metric({ publishedAt: "2026-10-31" })],
      ["metrics", metric({ source: "" })],
    ] as const) {
      const r = await admin.post(`${A()}/${path}`, body);
      expect([400, 422], `${path} ${JSON.stringify(body)}`).toContain(r.status);
    }
    expect((await admin.post(`${A()}/metrics`, metric({ pageId: pageIdB }))).status).toBe(404); // pagina de outro cliente
    expect((await admin.post(`${A()}/buttons`, { pageId: pageIdB, label: "X", destinationUrl: "https://exemplo.com.br" })).status).toBe(404);
  });

  it("STAFF nao publica (403); ADMIN publica; repetir publica nada (422)", async () => {
    expect((await staff.post(`${A()}/publish`, { from: "2026-10-01", to: "2026-10-31" })).status).toBe(403);
    expect((await admin.post(`${A()}/publish`, { from: "2026-10-01", to: "2026-10-31" })).json).toMatchObject({ published: 1 });
    expect((await admin.post(`${A()}/publish`, { from: "2026-10-01", to: "2026-10-31" })).status).toBe(422);
  });

  it("alterar a ativacao: so a agencia; id de outro cliente e 404", async () => {
    expect((await owner.patch(`${A()}/active`, { kind: "page", id: pageId, active: false })).status).toBe(403);
    expect((await admin.patch(`${A()}/active`, { kind: "page", id: pageIdB, active: false })).status).toBe(404);
    expect((await admin.patch(`${A()}/active`, { kind: "page", id: pageId, active: true })).status).toBe(200);
  });

  it("outra origem (CSRF) nao publica nem escreve", async () => {
    const r = await http(`${A()}/metrics`, { method: "POST", cookie: x.cookie.admin, origin: "https://outro-site.example", body: metric({ value: 3 }) });
    expect(r.status).toBeGreaterThanOrEqual(400);
  });
});
