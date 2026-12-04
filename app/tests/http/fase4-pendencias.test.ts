import { beforeAll, describe, expect, it } from "vitest";
import { civilDate } from "../integration/helpers/dates";
import { http } from "./helpers/http";
import { api, makePhase2World, type Phase2World } from "./helpers/phase2";

// Spec 0008 pelo app compilado: a tarefa diaria cria os lembretes, responde so contagens e cada um so ve o seu.

let x: Phase2World;
beforeAll(async () => {
  x = await makePhase2World();
});

const SECRET = "segredo-de-teste-das-tarefas-agendadas-0001";

describe("lembretes automaticos na tarefa diaria", () => {
  it("reuniao de amanha chega ao sino do cliente certo; a resposta so traz contagens", async () => {
    const base = `/api/admin/clients/${x.w.clientA}/meetings`;
    const title = `Reuniao de amanha ${Date.now()}`;
    const made = await api(x.cookie.admin).post(base, { title, date: civilDate(1), time: "10:00", timezone: "America/Maceio" });
    expect(made.status).toBe(201);
    expect((await api(x.cookie.admin).post(`${base}/${(made.json as { id: string }).id}/visibility`, { visibility: "COMPARTILHADO" })).status).toBe(200);
    const run = await http("/api/internal/jobs/daily", { method: "POST", body: {}, headers: { "x-job-secret": SECRET } });
    expect(run.status).toBe(200);
    const out = run.json as { followUps: number; errors: string[] };
    expect(out.errors).toEqual([]);
    expect(out.followUps).toBeGreaterThanOrEqual(1);
    expect(run.text).not.toContain(title);
    const mine = await api(x.cookie.ownerA).get("/api/me/notifications");
    expect(mine.text).toContain("Reunião amanhã");
    expect(mine.text).toContain(title);
    expect((await api(x.cookie.ownerB).get("/api/me/notifications")).text).not.toContain(title);
  });
});
