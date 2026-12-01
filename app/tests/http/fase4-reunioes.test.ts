import { beforeAll, describe, expect, it } from "vitest";
import { http } from "./helpers/http";
import { api, makePhase2World, type Phase2World } from "./helpers/phase2";

// Reunioes por HTTP real (app compilado): papeis (STAFF agenda, so o ADMIN compartilha), corpo fechado, hora e fuso validados,
// maquina de status, decisao e tarefa, IDOR entre clientes e CSRF; a pagina do cliente nao mostra o que e interno.

let x: Phase2World;
let admin: ReturnType<typeof api>;
let staff: ReturnType<typeof api>;
let owner: ReturnType<typeof api>;
let idB: string;
const A = () => `/api/admin/clients/${x.w.clientA}/meetings`;
const body = (extra: Record<string, unknown> = {}) => ({ title: "Alinhamento do mês", date: "2026-11-10", time: "14:30", timezone: "America/Maceio", agenda: "Resultados.", participants: ["Ana"], ...extra });

beforeAll(async () => {
  x = await makePhase2World();
  admin = api(x.cookie.admin);
  staff = api(x.cookie.staffA);
  owner = api(x.cookie.ownerA);
  idB = ((await admin.post(`/api/admin/clients/${x.w.clientB}/meetings`, body({ title: "Do cliente B" }))).json as { id: string }).id;
});

const create = async (who = admin, extra: Record<string, unknown> = {}) => ((await who.post(A(), body(extra))).json as { id: string }).id;

describe("registro e papeis", () => {
  it("STAFF agenda; dono nao escreve; sem sessao 401; corpo fechado e dados invalidos recusados", async () => {
    expect((await staff.post(A(), body())).status).toBe(201);
    expect((await owner.post(A(), body())).status).toBe(403);
    expect((await http(A(), { method: "POST", body: body() })).status).toBe(401);
    for (const extra of [{ status: "REALIZADA" }, { visibility: "COMPARTILHADO" }, { minutes: "ata" }, { clientId: x.w.clientB }, { title: "" }, { date: "2026-02-31" }, { date: "" }, { date: "nao e data" }, { time: "" }, { time: "25:00" }, { timezone: "Marte/Olympus" }, { link: "http://inseguro.example" }, { durationMinutes: 1 }, { participants: Array.from({ length: 21 }, (_, i) => `P${i}`) }]) {
      const r = await admin.post(A(), body(extra));
      expect([400, 422], JSON.stringify(extra)).toContain(r.status);
    }
  });
});

describe("status, decisao, tarefa e compartilhamento", () => {
  it("fluxo completo: realizar com ata, decisao, tarefas; transicao invalida 409; STAFF nao compartilha; ADMIN compartilha e o cliente passa a ver so o dele", async () => {
    const id = await create(staff);
    expect((await staff.post(`${A()}/${id}/decisions`, { text: "cedo demais" })).status).toBe(422); // so em realizada
    expect((await staff.post(`${A()}/${id}/status`, { to: "REALIZADA", minutes: "Foi ótima a reunião." })).status).toBe(200);
    expect((await staff.post(`${A()}/${id}/status`, { to: "AGENDADA" })).status).toBe(409);
    expect((await staff.post(`${A()}/${id}/decisions`, { text: "Aumentar a frequência dos stories." })).status).toBe(201);
    expect((await staff.post(`${A()}/${id}/tasks`, { title: "Enviar as fotos novas", ownerSide: "CLIENTE", ownerName: "Ana", dueOn: "2026-11-25" })).status).toBe(201);
    const secret = await staff.post(`${A()}/${id}/tasks`, { title: "Tarefa só da agência", ownerSide: "AGENCIA" });
    expect(secret.status).toBe(201);
    expect((await staff.post(`${A()}/${id}/tasks`, { title: "x", ownerSide: "OUTRO" })).status).toBe(422);
    expect((await staff.post(`${A()}/${id}/tasks`, { title: "x", ownerSide: "AGENCIA", dueOn: "" })).status).toBe(422);
    expect((await staff.patch(`${A()}/${id}/tasks/${(secret.json as { id: string }).id}`, { status: "CONCLUIDA" })).status).toBe(200);
    expect((await staff.post(`${A()}/${id}/visibility`, { visibility: "COMPARTILHADO" })).status).toBe(403);
    expect((await admin.post(`${A()}/${id}/visibility`, { visibility: "COMPARTILHADO" })).status).toBe(200);
    expect((await admin.patch(`${A()}/${id}`, body({ title: "outro" }))).status).toBe(409); // congelada
    expect((await admin.post(`${A()}/${id}/minutes`, { minutes: "mudou" })).status).toBe(409);
    const page = await http("/portal/meetings", { cookie: x.cookie.ownerA });
    expect(page.status).toBe(200);
    expect(page.text).toContain("Foi ótima a reunião.");
    expect(page.text).toContain("Aumentar a frequência dos stories.");
    expect(page.text).toContain("Enviar as fotos novas");
    expect(page.text).not.toContain("Tarefa só da agência");
  });

  it("reuniao interna nao aparece na pagina do cliente (dono nem colaborador)", async () => {
    await create(admin, { title: "Reunião interna secreta" });
    for (const cookie of [x.cookie.ownerA, x.cookie.collabA]) {
      const page = await http("/portal/meetings", { cookie });
      expect(page.text).not.toContain("Reunião interna secreta");
    }
  });

  it("id de outro cliente: 404; id malformado: 404; dono nao usa as rotas da agencia", async () => {
    expect((await admin.post(`${A()}/${idB}/status`, { to: "CANCELADA" })).status).toBe(404);
    expect((await admin.post(`${A()}/${idB}/tasks`, { title: "x", ownerSide: "AGENCIA" })).status).toBe(404);
    expect((await admin.post(`${A()}/nao-e-uuid/status`, { to: "CANCELADA" })).status).toBe(404);
    expect((await owner.post(`${A()}/${idB}/status`, { to: "CANCELADA" })).status).toBeGreaterThanOrEqual(400);
  });

  it("outra origem (CSRF) nao muda nada", async () => {
    const id = await create(admin);
    const r = await http(`${A()}/${id}/status`, { method: "POST", cookie: x.cookie.admin, origin: "https://outro-site.example", body: { to: "CANCELADA" } });
    expect(r.status).toBeGreaterThanOrEqual(400);
  });
});
