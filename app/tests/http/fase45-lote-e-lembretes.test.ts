import { beforeAll, describe, expect, it } from "vitest";
import { civilDate } from "../integration/helpers/dates";
import { err, http } from "./helpers/http";
import { api, makePhase2World, ownerDb, type Phase2World } from "./helpers/phase2";

// Spec 0006 por HTTP real: quem agenda, corpo estrito, inscricao de push e o service worker.

let x: Phase2World;
beforeAll(async () => {
  x = await makePhase2World();
});

const SECRET = "segredo-de-teste-das-tarefas-agendadas-0001";
const body = () => ({ title: "Aprovar as pecas", message: null, date: civilDate(2), time: "10:00", target: "APROVACOES", audience: "CLIENT_ALL", repeat: "NENHUMA" });
const base = (clientId: string) => `/api/admin/clients/${clientId}/reminders`;
const device = () => ({ endpoint: `https://web.push.apple.com/teste-${crypto.randomUUID()}`, keys: { p256dh: `B${"a".repeat(86)}`, auth: "a".repeat(22) } });

describe("lembretes", () => {
  it("so a agencia agenda e cancela; sem sessao, outro site, corpo estranho e outro cliente sao recusados", async () => {
    const path = base(x.w.clientA);
    for (const cookie of [x.cookie.ownerA, x.cookie.collabA, x.cookie.ownerB]) expect([403, 404]).toContain((await api(cookie).post(path, body())).status);
    expect((await http(path, { method: "POST", body: body() })).status).toBe(401);
    expect((await http(path, { method: "POST", body: body(), cookie: x.cookie.admin, origin: "https://outro-site.example" })).status).toBe(403);
    expect((await api(x.cookie.staffA).post(base(x.w.clientB), body())).status).toBe(404);
    expect((await api(x.cookie.admin).post(path, { ...body(), clientId: x.w.clientB })).status).toBe(422);
    expect(err(await api(x.cookie.admin).post(path, { ...body(), date: civilDate(-2) }))?.code).toBe("PAST_TIME");
    const created = await api(x.cookie.staffA).post(path, body());
    expect(created.status).toBe(201);
    const { id } = created.json as { id: string };
    expect((await api(x.cookie.ownerA).post(`${path}/${id}/cancel`, {})).status).toBe(403);
    expect((await api(x.cookie.admin).post(`${base(x.w.clientB)}/${id}/cancel`, {})).status).toBe(404);
    expect((await api(x.cookie.admin).post(`${path}/nao-e-uuid/cancel`, {})).status).toBe(404);
    expect((await api(x.cookie.admin).post(`${path}/${id}/cancel`, {})).status).toBe(200);
  });

  it("a tarefa de 5 minutos dispara o vencido e responde so contagens", async () => {
    const created = await api(x.cookie.admin).post(base(x.w.clientA), body());
    const { id } = created.json as { id: string };
    await ownerDb.$executeRaw`UPDATE scheduled_reminders SET next_run_at = now() - interval '1 minute' WHERE id = ${id}::uuid`;
    const run = await http("/api/internal/jobs/drain", { method: "POST", body: {}, headers: { "x-job-secret": SECRET } });
    expect(run.status).toBe(200);
    const out = run.json as { scheduled: { fired: number; notified: number }; errors: string[]; push: unknown };
    expect(out.errors).toEqual([]);
    expect(out.scheduled.fired).toBeGreaterThanOrEqual(1);
    expect(run.text).not.toContain("@");
    expect(await ownerDb.notification.count({ where: { entityId: id, type: "REMINDER" } })).toBe(out.scheduled.notified);
    const mine = await api(x.cookie.ownerA).get("/api/me/notifications");
    expect(mine.text).toContain("Aprovar as pecas");
  });
});

describe("push no aparelho", () => {
  it("exige sessao e origem; recusa endereco desconhecido; inscreve e remove so o proprio", async () => {
    expect((await http("/api/me/push", { method: "POST", body: device() })).status).toBe(401);
    expect((await http("/api/me/push", { method: "POST", body: device(), cookie: x.cookie.ownerA, origin: "https://outro-site.example" })).status).toBe(403);
    expect(err(await api(x.cookie.ownerA).post("/api/me/push", { ...device(), endpoint: "https://127.0.0.1/interno-qualquer" }))?.code).toBe("PUSH_ENDPOINT");
    expect((await api(x.cookie.ownerA).post("/api/me/push", { ...device(), userId: x.w.collabA.id })).status).toBe(422);
    const d = device();
    expect((await api(x.cookie.ownerA).post("/api/me/push", d)).status).toBe(201);
    const count = () => ownerDb.pushSubscription.count({ where: { endpoint: d.endpoint } });
    expect(await count()).toBe(1);
    await http("/api/me/push", { method: "DELETE", body: { endpoint: d.endpoint }, cookie: x.cookie.collabA });
    expect(await count()).toBe(1);
    expect((await http("/api/me/push", { method: "DELETE", body: { endpoint: d.endpoint }, cookie: x.cookie.ownerA })).status).toBe(200);
    expect(await count()).toBe(0);
  });

  it("o service worker e publico, nao fica em cache e nao intercepta pedidos", async () => {
    const r = await http("/sw.js");
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toContain("no-cache");
    expect(r.text).not.toContain('addEventListener("fetch"');
  });
});
