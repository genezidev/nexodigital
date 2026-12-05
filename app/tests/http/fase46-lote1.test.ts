import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { civilDate } from "../integration/helpers/dates";
import { sys } from "../integration/helpers/phase2";
import { err, http } from "./helpers/http";
import { api, makePhase2World, ownerDb, type Phase2World } from "./helpers/phase2";

// Spec 0011, lote 1, por HTTP real: decisao do roteiro, versao antiga de plano e lembrete na hora.

let x: Phase2World;
beforeAll(async () => {
  x = await makePhase2World();
});

const foreign = "https://outro-site.example";

describe("decisao do roteiro", () => {
  it("so quem aprova no cliente; sem sessao, outro site, corpo estranho, outro cliente e agencia sao recusados", async () => {
    const { id } = await sys((tx) => tx.script.create({ data: { clientId: x.w.clientA, title: "Roteiro para decidir", status: "ENVIADO" } }));
    const path = `/api/portal/scripts/${id}/decision`;
    const ok = { decision: "APROVADO" };
    expect((await http(path, { method: "POST", body: ok })).status).toBe(401);
    expect((await http(path, { method: "POST", body: ok, cookie: x.cookie.ownerA, origin: foreign })).status).toBe(403);
    expect((await api(x.cookie.ownerA).post(path, { ...ok, clientId: x.w.clientB })).status).toBe(422);
    expect((await api(x.cookie.collabA).post(path, ok)).status).toBe(403);
    for (const cookie of [x.cookie.admin, x.cookie.staffA]) expect([403, 404]).toContain((await api(cookie).post(path, ok)).status);
    expect((await api(x.cookie.ownerB).post(path, ok)).status).toBe(404);
    expect(err(await api(x.cookie.ownerA).post(path, { decision: "AJUSTE", comment: "curto" }))?.code).toBe("REASON_REQUIRED");
    expect((await ownerDb.script.findUniqueOrThrow({ where: { id } })).clientDecision).toBeNull();
    const done = await api(x.cookie.collabApprover).post(path, ok);
    expect(done.status).toBe(200);
    expect(done.json).toEqual({ ok: true, status: "AGUARDANDO_GRAVACAO" });
    expect((await api(x.cookie.ownerA).post(path, ok)).status).toBe(409);
  });
});

describe("versao antiga de plano", () => {
  it("so o administrador, com o nome certo, e nunca a mais recente", async () => {
    const code = `http-${randomUUID().slice(0, 8)}`;
    const version = (n: number) =>
      sys((tx) => tx.servicePlan.create({ data: { code, version: n, name: `Plano ${code} v${n}`, monthlyAmountCents: 1000, monthlyQuota: 4, revisionsPerPiece: 1, approvalDeadlineBusinessDays: 2, scope: "Escopo ficticio", exclusions: "Nada" } }));
    const [v1, v2] = [await version(1), await version(2)];
    const path = (id: string) => `/api/admin/plans/${id}/purge-version`;
    expect((await http(path(v1.id), { method: "POST", body: { confirm: v1.name } })).status).toBe(401);
    expect((await http(path(v1.id), { method: "POST", body: { confirm: v1.name }, cookie: x.cookie.admin, origin: foreign })).status).toBe(403);
    for (const cookie of [x.cookie.staffA, x.cookie.ownerA]) expect((await api(cookie).post(path(v1.id), { confirm: v1.name })).status).toBe(403);
    expect((await api(x.cookie.admin).post(path(v2.id), { confirm: v2.name })).status).toBe(404);
    expect(err(await api(x.cookie.admin).post(path(v1.id), { confirm: "outro nome" }))?.code).toBe("CONFIRM_MISMATCH");
    expect((await http(path(v1.id), { cookie: x.cookie.admin })).status).toBe(200);
    expect((await api(x.cookie.admin).post(path(v1.id), { confirm: v1.name })).status).toBe(200);
    expect(await ownerDb.servicePlan.count({ where: { code } })).toBe(1);
  });
});

describe("lembrete enviado na hora", () => {
  it("so a agencia daquele cliente envia; responde quantos receberam", async () => {
    const base = `/api/admin/clients/${x.w.clientA}/reminders`;
    const created = await api(x.cookie.admin).post(base, { title: "Gravar hoje", message: null, date: civilDate(2), time: "10:00", target: "ROTEIROS", audience: "CLIENT_ALL", repeat: "NENHUMA" });
    const { id } = created.json as { id: string };
    const path = `${base}/${id}/send`;
    expect((await http(path, { method: "POST", body: {} })).status).toBe(401);
    expect((await http(path, { method: "POST", body: {}, cookie: x.cookie.admin, origin: foreign })).status).toBe(403);
    expect((await api(x.cookie.ownerA).post(path, {})).status).toBe(403);
    expect((await api(x.cookie.admin).post(`/api/admin/clients/${x.w.clientB}/reminders/${id}/send`, {})).status).toBe(404);
    expect((await api(x.cookie.staffFree).post(path, {})).status).toBe(404);
    const sent = await api(x.cookie.staffA).post(path, {});
    expect(sent.status).toBe(200);
    expect((sent.json as { recipients: number }).recipients).toBeGreaterThanOrEqual(2);
    expect((await api(x.cookie.admin).post(path, {})).status).toBe(409);
    expect((await api(x.cookie.ownerA).post(path, {})).status).toBe(403);
    expect((await http("/api/me/notifications", { cookie: x.cookie.ownerA })).text).toContain("Gravar hoje");
  });
});
