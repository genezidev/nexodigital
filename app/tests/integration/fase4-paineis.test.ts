import { beforeAll, describe, expect, it } from "vitest";
import { resolveTenantContext, type TenantContext } from "@/server/authorization/context";
import type { Actor } from "@/server/services/access";
import { loadAgencyDashboard, loadClientDashboard } from "@/server/services/dashboard";
import { createImprovement, setImprovementStatus, setImprovementVisibility } from "@/server/services/improvements";
import { addTask, createMeeting, setMeetingStatus, setMeetingVisibility } from "@/server/services/meetings";
import { createAccount, publishMetrics, recordMetric } from "@/server/services/metrics";
import { makeStaffAssigned } from "./helpers/phase2";
import { appDb, makeWorld, type World } from "./helpers/world";

// Paineis (spec 0005, P6) contra o banco real: cada bloco so mostra o que a pessoa pode ler (rascunho e interno nunca aparecem para o
// cliente), dado ausente e dito (nunca zero), colaborador nao recebe cobranca, STAFF so ve os clientes atribuidos e sem financeiro.

let w: World;
let admin: TenantContext;
let owner: TenantContext;
let collab: TenantContext;
let ownerB: TenantContext;
let adminActor: Actor;
let staffActor: Actor;
let staffUserId: string;

const TZ = "America/Maceio";
const ctxOf = (userId: string, clientId: string) => resolveTenantContext(appDb, { userId, activeClientId: clientId });
const dateIn = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const dash = (ctx: TenantContext) => loadClientDashboard(appDb, ctx, TZ);

beforeAll(async () => {
  w = await makeWorld();
  const staff = await makeStaffAssigned(w.clientA, "staff-painel");
  staffUserId = staff.id;
  admin = await ctxOf(w.admin.id, w.clientA);
  owner = await ctxOf(w.ownerA.id, w.clientA);
  collab = await ctxOf(w.collabA.id, w.clientA);
  ownerB = await ctxOf(w.ownerB.id, w.clientB);
  adminActor = { userId: w.admin.id, role: "ADMIN", name: "Admin", email: w.admin.email };
  staffActor = { userId: staff.id, role: "STAFF", name: "Staff", email: staff.email };
});

describe("painel do cliente", () => {
  it("sem nada publicado: sem indicador, sem melhoria, sem reuniao, e o dado ausente e dito (nunca zero inventado)", async () => {
    const d = await dash(owner);
    expect(d.metrics).toEqual([]);
    expect(d.metricsUpdatedAt).toBeNull();
    expect(d.improvements).toEqual([]);
    expect(d.nextMeeting).toBeNull();
    expect(d.actions).toMatchObject({ openTasks: 0, overdueTasks: 0, invoice: null });
  });

  it("indicador em rascunho nao aparece; depois de publicado aparece com a data de atualizacao", async () => {
    const acc = (await createAccount(appDb, admin, { network: "INSTAGRAM", handle: "@painel" })).id;
    await recordMetric(appDb, admin, { accountId: acc, metricKey: "VISUALIZACOES", origin: "TOTAL", periodStart: "2026-10-01", periodEnd: "2026-10-31", value: 1500, source: "Instagram Insights" } as never);
    expect((await dash(owner)).metrics).toEqual([]);
    expect((await dash(owner)).metricsUpdatedAt).toBeNull();
    await publishMetrics(appDb, admin, { from: "2026-10-01", to: "2026-10-31" });
    const d = await dash(owner);
    expect(d.metrics).toHaveLength(1);
    expect(d.metrics![0]).toMatchObject({ metricKey: "VISUALIZACOES", current: { value: 1500 } });
    expect(d.metricsUpdatedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect((await dash(ownerB)).metrics).toEqual([]); // outro cliente
  });

  it("melhorias recentes: so a concluida e compartilhada, no maximo tres", async () => {
    const mk = async (title: string, done: boolean, share: boolean) => {
      const { id } = await createImprovement(appDb, admin, { category: "BONUS", title, description: "d", occurredOn: "2026-11-20" });
      if (done) await setImprovementStatus(appDb, admin, id, { to: "CONCLUIDA" });
      if (share) await setImprovementVisibility(appDb, admin, id, "COMPARTILHADO");
    };
    await mk("Interna concluida", true, false);
    await mk("Compartilhada em andamento", false, true);
    for (const n of ["A", "B", "C", "D"]) await mk(`Visivel ${n}`, true, true);
    const items = (await dash(owner)).improvements!;
    expect(items).toHaveLength(3);
    expect(items.every((i) => i.title.startsWith("Visivel"))).toBe(true);
  });

  it("proxima reuniao: so a compartilhada e futura; tarefas abertas contam so as do cliente, com as atrasadas", async () => {
    const base = { time: "10:00", timezone: TZ, participants: [] as string[] };
    const hidden = (await createMeeting(appDb, admin, { ...base, title: "Interna futura", date: dateIn(2) } as never)).id;
    expect((await dash(owner)).nextMeeting).toBeNull();
    const shown = (await createMeeting(appDb, admin, { ...base, title: "Compartilhada futura", date: dateIn(5) } as never)).id;
    await setMeetingVisibility(appDb, admin, shown, "COMPARTILHADO");
    expect((await dash(owner)).nextMeeting?.id).toBe(shown);
    expect((await dash(collab)).nextMeeting?.id).toBe(shown);
    // reuniao realizada compartilhada com tarefas
    const held = (await createMeeting(appDb, admin, { ...base, title: "Passada", date: "2026-11-10" } as never)).id;
    await setMeetingStatus(appDb, admin, held, { to: "REALIZADA" });
    await addTask(appDb, admin, held, { title: "Atrasada do cliente", ownerSide: "CLIENTE", dueOn: "2026-11-15" });
    await addTask(appDb, admin, held, { title: "Em dia do cliente", ownerSide: "CLIENTE", dueOn: "2999-01-01" });
    await addTask(appDb, admin, held, { title: "Interna da agencia", ownerSide: "AGENCIA", dueOn: "2026-11-15" });
    expect((await dash(owner)).actions).toMatchObject({ openTasks: 0, overdueTasks: 0 }); // reuniao ainda interna
    await setMeetingVisibility(appDb, admin, held, "COMPARTILHADO");
    expect((await dash(owner)).actions).toMatchObject({ openTasks: 2, overdueTasks: 1 });
    expect((await dash(ownerB)).actions.openTasks).toBe(0);
    expect(hidden).toBeTruthy();
  });

  it("o colaborador nao recebe cobranca nem plano com valor; o dono ve o painel do proprio cliente", async () => {
    const c = await dash(collab);
    expect(c.actions.invoice).toBeNull();
    expect(c.actions.canApprove).toBe(false);
    expect(JSON.stringify(c.plan)).not.toContain("amountCents\":");
  });
});

describe("painel da agencia", () => {
  it("o ADMIN ve as pendencias do cliente (reuniao na semana, tarefa atrasada) e o numero de clientes sem pendencia", async () => {
    const d = await loadAgencyDashboard(appDb, adminActor);
    const a = d.clients.find((c) => c.clientId === w.clientA)!;
    expect(a).toBeDefined();
    expect(a.meetingsThisWeek).toBeGreaterThanOrEqual(2); // a interna (em 2 dias) e a compartilhada (em 5)
    expect(a.overdueTasks).toBeGreaterThanOrEqual(2); // a do cliente e a da agencia
    expect(a.overdueInvoices).toBe(0); // o ADMIN le o financeiro: numero, nao ausencia
    expect(a.total).toBeGreaterThan(0);
    expect(d.clients.map((c) => c.total)).toEqual([...d.clients.map((c) => c.total)].sort((x, y) => y - x));
  });

  it("o STAFF so ve cliente atribuido e nunca o financeiro sem concessao", async () => {
    const d = await loadAgencyDashboard(appDb, staffActor);
    expect(d.clients.map((c) => c.clientId)).toContain(w.clientA);
    expect(d.clients.map((c) => c.clientId)).not.toContain(w.clientB);
    const a = d.clients.find((c) => c.clientId === w.clientA)!;
    expect(a.overdueInvoices).toBeNull();
    expect(staffUserId).toBeTruthy();
  });
});
