import { beforeAll, describe, expect, it } from "vitest";
import { civilDate } from "../integration/helpers/dates";
import { err, http } from "./helpers/http";
import { api, makePhase2World, ownerDb, type Phase2World } from "./helpers/phase2";

// Spec 0011, lote 2, por HTTP real: excluir item avulso (so ADMIN, no cliente da URL, com a palavra quando pedir).

let x: Phase2World;
beforeAll(async () => {
  x = await makePhase2World();
});

const foreign = "https://outro-site.example";
const zero = "00000000-0000-0000-0000-000000000000";

describe("excluir lembrete e contrato", () => {
  it("so o administrador; sem sessao, outro site, outro cliente, tipo estranho e corpo estranho sao recusados", async () => {
    const base = `/api/admin/clients/${x.w.clientA}`;
    const created = await api(x.cookie.admin).post(`${base}/reminders`, { title: "Excluir por HTTP", message: null, date: civilDate(2), time: "10:00", target: "ROTEIROS", audience: "CLIENT_ALL", repeat: "NENHUMA" });
    const { id } = created.json as { id: string };
    const path = `${base}/purge-item/reminder/${id}`;
    expect((await http(path)).status).toBe(401);
    expect((await http(path, { method: "POST", body: {} })).status).toBe(401);
    expect((await http(path, { method: "POST", body: {}, cookie: x.cookie.admin, origin: foreign })).status).toBe(403);
    for (const cookie of [x.cookie.staffA, x.cookie.ownerA]) {
      expect((await http(path, { cookie })).status).toBe(403);
      expect((await api(cookie).post(path, {})).status).toBe(403);
    }
    expect((await http(`/api/admin/clients/${x.w.clientB}/purge-item/reminder/${id}`, { cookie: x.cookie.admin })).status).toBe(404);
    expect((await http(`${base}/purge-item/client/${id}`, { cookie: x.cookie.admin })).status).toBe(404);
    expect((await http(`${base}/purge-item/reminder/${zero}`, { cookie: x.cookie.admin })).status).toBe(404);
    expect((await http(`${base}/purge-item/reminder/nao-e-uuid`, { cookie: x.cookie.admin })).status).toBe(404);
    expect((await api(x.cookie.admin).post(path, { confirm: "", extra: 1 })).status).toBe(422);
    const dry = await http(path, { cookie: x.cookie.admin });
    expect(dry.status).toBe(200);
    expect(dry.text).toContain("Lembretes");
    expect(await ownerDb.scheduledReminder.count({ where: { id } })).toBe(1);
    expect((await api(x.cookie.admin).post(path, {})).status).toBe(200);
    expect(await ownerDb.scheduledReminder.count({ where: { id } })).toBe(0);
    expect((await api(x.cookie.admin).post(path, {})).status).toBe(404);
  });

  it("contrato enviado pede a palavra EXCLUIR", async () => {
    const base = `/api/admin/clients/${x.w.clientA}`;
    const made = await api(x.cookie.admin).post(`${base}/contracts`, { title: "Contrato por HTTP", documentUrl: "https://docs.exemplo.com.br/h" });
    const { id } = made.json as { id: string };
    expect((await api(x.cookie.admin).patch(`${base}/contracts/${id}`, { status: "ENVIADO", visibility: "COMPARTILHADO" })).status).toBe(200);
    const path = `${base}/purge-item/contract/${id}`;
    expect(((await http(path, { cookie: x.cookie.admin })).json as { word?: string }).word).toBe("EXCLUIR");
    expect(err(await api(x.cookie.admin).post(path, { confirm: "" }))?.code).toBe("CONFIRM_MISMATCH");
    expect(await ownerDb.contract.count({ where: { id } })).toBe(1);
    expect((await api(x.cookie.admin).post(path, { confirm: "EXCLUIR" })).status).toBe(200);
    expect(await ownerDb.contract.count({ where: { id } })).toBe(0);
  });
});
