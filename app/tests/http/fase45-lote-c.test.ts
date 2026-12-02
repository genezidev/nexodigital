import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { err, http } from "./helpers/http";
import { api, makePhase2, makePhase2World, ownerDb, type Phase2World } from "./helpers/phase2";

// Exclusao definitiva e edicao de plano por HTTP real (app compilado): so ADMIN, sem sessao 401, outro site recusado, corpo fechado,
// nome errado nao apaga, assinatura de outro cliente = 404, e depois de excluido o cliente some das rotas e das telas.

let x: Phase2World;
let admin: ReturnType<typeof api>;
let staff: ReturnType<typeof api>;
let owner: ReturnType<typeof api>;
let nameA: string;
let planId: string;
let clientC: string;
let subC: string;

beforeAll(async () => {
  x = await makePhase2World();
  admin = api(x.cookie.admin);
  staff = api(x.cookie.staffA);
  owner = api(x.cookie.ownerA);
  nameA = (await ownerDb.client.findUniqueOrThrow({ where: { id: x.w.clientA } })).name;
  clientC = (await ownerDb.client.create({ data: { name: "Cliente Descartavel", slug: `desc-${randomUUID().slice(0, 8)}` } })).id;
  const data = await makePhase2(clientC, x.w.admin.id, x.w.ownerB.id);
  subC = data.subscriptionId;
  planId = data.planId;
});

const clientPurge = () => `/api/admin/clients/${x.w.clientA}/purge`;
const subPurge = (client = clientC) => `/api/admin/clients/${client}/subscriptions/${subC}/purge`;
const planBody = { name: "Plano editado", monthlyAmountCents: 5000, monthlyQuota: 3, revisionsPerPiece: 1, approvalDeadlineBusinessDays: 2, scope: "novo", exclusions: "" };

describe("quem pode", () => {
  it("STAFF e pessoa do cliente recebem 403 (previa e exclusao) e sem sessao 401; nada some", async () => {
    for (const path of [clientPurge(), `/api/admin/plans/${planId}/purge`, subPurge()]) {
      for (const who of [staff, owner]) {
        expect([403, 404], path).toContain((await who.get(path)).status);
        expect([403, 404], path).toContain((await who.post(path, { confirm: nameA })).status);
      }
      expect((await http(path)).status, path).toBe(401);
      expect((await http(path, { method: "POST", body: { confirm: nameA } })).status, path).toBe(401);
    }
    expect((await staff.patch(`/api/admin/plans/${planId}`, planBody)).status).toBe(403);
    expect((await http(`/api/admin/plans/${planId}`, { method: "PATCH", body: planBody })).status).toBe(401);
    expect(await ownerDb.client.count({ where: { id: { in: [x.w.clientA, clientC] } } })).toBe(2);
  });

  it("pedido de outro site e recusado, mesmo com a sessao do ADMIN", async () => {
    const r = await http(clientPurge(), { method: "POST", body: { confirm: nameA }, cookie: x.cookie.admin, origin: "https://outro-site.example" });
    expect(r.status).toBe(403);
    expect(await ownerDb.client.count({ where: { id: x.w.clientA } })).toBe(1);
  });
});

describe("editar plano", () => {
  it("ADMIN edita; codigo no corpo e recusado; plano inexistente 404", async () => {
    expect((await admin.patch(`/api/admin/plans/${planId}`, planBody)).status).toBe(200);
    expect((await ownerDb.servicePlan.findUniqueOrThrow({ where: { id: planId } })).name).toBe("Plano editado");
    expect((await admin.patch(`/api/admin/plans/${planId}`, { ...planBody, code: "troca" })).status).toBe(422);
    expect((await admin.patch(`/api/admin/plans/${randomUUID()}`, planBody)).status).toBe(404);
  });
});

describe("excluir", () => {
  it("assinatura: previa nao apaga; nome errado 422; pela URL de outro cliente 404; com o nome certo apaga", async () => {
    const preview = await admin.get(subPurge());
    expect(preview.status).toBe(200);
    expect(preview.json).toMatchObject({ name: "Cliente Descartavel" });
    expect(await ownerDb.subscription.count({ where: { id: subC } })).toBe(1);
    const wrong = await admin.post(subPurge(), { confirm: "cliente descartavel" });
    expect(wrong.status).toBe(422);
    expect(err(wrong)?.code).toBe("CONFIRM_MISMATCH");
    expect((await admin.get(subPurge(x.w.clientA))).status).toBe(404);
    expect((await admin.post(subPurge(x.w.clientA), { confirm: nameA })).status).toBe(404);
    for (const body of [{}, { confirm: "" }, { confirm: "Cliente Descartavel", force: true }]) expect((await admin.post(subPurge(), body)).status, JSON.stringify(body)).toBe(422);
    expect((await admin.post(subPurge(), { confirm: "Cliente Descartavel" })).status).toBe(200);
    expect(await ownerDb.subscription.count({ where: { id: subC } })).toBe(0);
    expect(await ownerDb.editorialCycle.count({ where: { clientId: clientC } })).toBe(0);
  });

  it("plano: previa lista os clientes afetados; apagar com o nome do plano", async () => {
    const preview = await admin.get(`/api/admin/plans/${planId}/purge`);
    expect(preview.status).toBe(200);
    expect((await admin.post(`/api/admin/plans/${planId}/purge`, { confirm: "Plano editado" })).status).toBe(200);
    expect(await ownerDb.servicePlan.count({ where: { id: planId } })).toBe(0);
  });

  it("cliente: apaga tudo, a pessoa dele perde o acesso e a rota do cliente passa a dar 404", async () => {
    expect((await owner.get("/api/portal/client")).status).toBe(200);
    expect((await admin.get(clientPurge())).status).toBe(200);
    const done = await admin.post(clientPurge(), { confirm: nameA });
    expect(done.status).toBe(200);
    expect((await owner.get("/api/portal/client")).status).toBe(401);
    expect((await admin.get(`/api/admin/clients/${x.w.clientA}`)).status).toBe(404);
    expect((await admin.get(clientPurge())).status).toBe(404);
    expect((await admin.get(`/api/admin/clients/${x.w.clientB}`)).status).toBe(200);
  });
});
