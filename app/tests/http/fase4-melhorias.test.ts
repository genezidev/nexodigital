import { beforeAll, describe, expect, it } from "vitest";
import { http } from "./helpers/http";
import { api, makePhase2World, type Phase2World } from "./helpers/phase2";

// Melhorias por HTTP real (app compilado): papeis (STAFF registra, so o ADMIN compartilha), corpo fechado, maquina de status,
// evidencia so https, IDOR entre clientes e CSRF.

let x: Phase2World;
let admin: ReturnType<typeof api>;
let staff: ReturnType<typeof api>;
let owner: ReturnType<typeof api>;
let idB: string;
const A = () => `/api/admin/clients/${x.w.clientA}/improvements`;
const body = (extra: Record<string, unknown> = {}) => ({ category: "BONUS", title: "Ajuste do perfil", description: "Reordenamos os destaques.", expectedBenefit: "Mais contatos.", occurredOn: "2026-11-20", ...extra });

beforeAll(async () => {
  x = await makePhase2World();
  admin = api(x.cookie.admin);
  staff = api(x.cookie.staffA);
  owner = api(x.cookie.ownerA);
  idB = ((await admin.post(`/api/admin/clients/${x.w.clientB}/improvements`, body({ title: "Do cliente B" }))).json as { id: string }).id;
});

const create = async (who = admin, extra: Record<string, unknown> = {}) => ((await who.post(A(), body(extra))).json as { id: string }).id;

describe("registro e papeis", () => {
  it("STAFF registra; dono nao escreve; sem sessao 401; corpo fechado e dados invalidos recusados", async () => {
    expect((await staff.post(A(), body())).status).toBe(201);
    expect((await owner.post(A(), body())).status).toBe(403);
    expect((await http(A(), { method: "POST", body: body() })).status).toBe(401);
    for (const extra of [{ status: "CONCLUIDA" }, { visibility: "COMPARTILHADO" }, { observedBenefit: "ja ganhou" }, { clientId: x.w.clientB }, { category: "OUTRO" }, { title: "" }, { description: "" }, { occurredOn: "2026-02-31" }, { occurredOn: "" }, { occurredOn: "nao e data" }]) {
      const r = await admin.post(A(), body(extra));
      expect([400, 422], JSON.stringify(extra)).toContain(r.status);
    }
  });
});

describe("status, evidencia e compartilhamento", () => {
  it("fluxo completo: em andamento, evidencia, concluir com beneficio observado; transicao invalida 409; STAFF nao compartilha; ADMIN compartilha e o cliente passa a ver", async () => {
    const id = await create(staff);
    expect((await staff.post(`${A()}/${id}/status`, { to: "EM_ANDAMENTO" })).status).toBe(200);
    expect((await staff.post(`${A()}/${id}/evidence`, { url: "https://exemplo.com.br/print", label: "Print" })).status).toBe(201);
    expect((await staff.post(`${A()}/${id}/evidence`, { url: "http://golpe.example/x" })).status).toBe(422);
    expect((await staff.post(`${A()}/${id}/evidence`, { url: "https://exemplo.com.br/print" })).status).toBe(409);
    expect((await staff.post(`${A()}/${id}/status`, { to: "PLANEJADA", observedBenefit: "x" })).status).toBe(422); // observado so ao concluir
    expect((await staff.post(`${A()}/${id}/status`, { to: "EM_ANDAMENTO" })).status).toBe(409); // ja esta em andamento
    expect((await staff.post(`${A()}/${id}/status`, { to: "CONCLUIDA", observedBenefit: "Mais contatos no período." })).status).toBe(200);
    expect((await staff.post(`${A()}/${id}/status`, { to: "PLANEJADA" })).status).toBe(409);
    expect((await staff.post(`${A()}/${id}/visibility`, { visibility: "COMPARTILHADO" })).status).toBe(403);
    expect((await admin.post(`${A()}/${id}/visibility`, { visibility: "COMPARTILHADO" })).status).toBe(200);
    // congelada: editar recusado (409)
    expect((await admin.patch(`${A()}/${id}`, { title: "outro", description: "d", occurredOn: "2026-11-20" })).status).toBe(409);
    // o cliente passa a ver pela pagina do portal (a pagina e renderizada no servidor)
    const page = await http("/portal/improvements", { cookie: x.cookie.ownerA });
    expect(page.status).toBe(200);
    expect(page.text).toContain("Mais contatos no período.");
  });

  it("rascunho e concluida-interna nao aparecem na pagina do cliente", async () => {
    const hidden = await create(admin, { title: "Melhoria interna secreta" });
    await admin.post(`${A()}/${hidden}/status`, { to: "CONCLUIDA" });
    const page = await http("/portal/improvements", { cookie: x.cookie.ownerA });
    expect(page.text).not.toContain("Melhoria interna secreta");
    const collab = await http("/portal/improvements", { cookie: x.cookie.collabA });
    expect(collab.text).not.toContain("Melhoria interna secreta");
  });

  it("id de outro cliente: 404; id malformado: 404; dono nao usa as rotas da agencia", async () => {
    expect((await admin.post(`${A()}/${idB}/status`, { to: "EM_ANDAMENTO" })).status).toBe(404);
    expect((await admin.post(`${A()}/${idB}/evidence`, { url: "https://exemplo.com.br/y" })).status).toBe(404);
    expect((await admin.post(`${A()}/nao-e-uuid/status`, { to: "EM_ANDAMENTO" })).status).toBe(404);
    expect((await owner.post(`${A()}/${idB}/status`, { to: "CONCLUIDA" })).status).toBeGreaterThanOrEqual(400);
  });

  it("outra origem (CSRF) nao muda nada", async () => {
    const id = await create(admin);
    const r = await http(`${A()}/${id}/status`, { method: "POST", cookie: x.cookie.admin, origin: "https://outro-site.example", body: { to: "EM_ANDAMENTO" } });
    expect(r.status).toBeGreaterThanOrEqual(400);
  });
});
