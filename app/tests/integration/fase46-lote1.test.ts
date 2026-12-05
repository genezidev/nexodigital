import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { resolveTenantContext, type TenantContext } from "@/server/authorization/context";
import { withTenant } from "@/server/db/scope";
import { ConflictError, DomainRuleError, ForbiddenError, NotFoundError } from "@/server/errors";
import { previewPlanVersionPurge, purgePlanVersion } from "@/server/services/purge";
import { createReminder, reminderDeliveries, sendReminderNow, type ReminderInput } from "@/server/services/reminders";
import { decideScript, transitionScript } from "@/server/services/scripts";
import { civilDate } from "./helpers/dates";
import { makeCollaboratorWithApproval, makePhase2, makeStaffAssigned, sys } from "./helpers/phase2";
import { appDb, makeUser, makeWorld, ownerDb, type World } from "./helpers/world";

// Spec 0011, lote 1: decisao do cliente sobre o roteiro, exclusao de versao antiga de plano e envio de lembrete na hora.

let w: World;
let admin: TenantContext;
let owner: TenantContext;
let ownerB: TenantContext;
const ctxOf = (userId: string, clientId: string) => resolveTenantContext(appDb, { userId, activeClientId: clientId });
const script = (status: "ENVIADO" | "AGUARDANDO_APROVACAO" | "RASCUNHO", contentId?: string, clientId = w.clientA) =>
  sys((tx) => tx.script.create({ data: { clientId, title: `Roteiro ${randomUUID().slice(0, 8)}`, status, contentId } })).then((r) => r.id);
const rowOf = (id: string) => ownerDb.script.findUniqueOrThrow({ where: { id } });
const approve = (ctx: TenantContext, id: string) => decideScript(appDb, ctx, id, { decision: "APROVADO" });
const adjust = (ctx: TenantContext, id: string, comment = "Troque a abertura do roteiro.") => decideScript(appDb, ctx, id, { decision: "AJUSTE", comment });

beforeAll(async () => {
  w = await makeWorld();
  admin = await ctxOf(w.admin.id, w.clientA);
  owner = await ctxOf(w.ownerA.id, w.clientA);
  ownerB = await ctxOf(w.ownerB.id, w.clientB);
});

describe("cliente decide o roteiro", () => {
  it("aprovar libera a gravacao e guarda quem e quando; a agencia e avisada", async () => {
    const id = await script("ENVIADO");
    expect(await approve(owner, id)).toEqual({ status: "AGUARDANDO_GRAVACAO" });
    const row = await rowOf(id);
    expect(row).toMatchObject({ clientDecision: "APROVADO", clientDecidedById: w.ownerA.id });
    expect(row.clientDecidedAt).not.toBeNull();
    expect(await ownerDb.notification.count({ where: { entityId: id, type: "SCRIPT_APPROVED", userId: w.admin.id } })).toBe(1);
    await expect(approve(owner, id)).rejects.toMatchObject({ code: "NOT_AWAITING" });
  });

  it("so quem aprova no cliente; a agencia nunca; outro cliente nao alcanca; rascunho nao existe para o cliente", async () => {
    const id = await script("ENVIADO");
    const staff = await makeStaffAssigned(w.clientA, "staff-roteiro");
    for (const ctx of [admin, await ctxOf(staff.id, w.clientA), await ctxOf(w.collabA.id, w.clientA)]) {
      await expect(approve(ctx, id)).rejects.toBeInstanceOf(ForbiddenError);
    }
    await expect(approve(ownerB, id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(approve(owner, await script("RASCUNHO"))).rejects.toBeInstanceOf(NotFoundError);
    // Pelo banco, sem passar pelo servico: a funcao recusa a agencia e o app nao escreve a decisao direto.
    await expect(withTenant(appDb, admin, (s) => s.tx.$queryRaw`SELECT nexo_script_decide(${id}::uuid, 'APROVADO') AS status`)).rejects.toThrow();
    await expect(withTenant(appDb, admin, (s) => s.tx.script.update({ where: { id }, data: { clientDecision: "APROVADO", clientDecidedAt: new Date() } }))).rejects.toThrow();
    expect((await rowOf(id)).clientDecision).toBeNull();
    const approver = await makeCollaboratorWithApproval(w.clientA);
    expect(await approve(await ctxOf(approver.id, w.clientA), id)).toEqual({ status: "AGUARDANDO_GRAVACAO" });
  });

  it("pedir ajuste exige texto, vira comentario e espera a agencia; reenviar apaga a decisao", async () => {
    const id = await script("ENVIADO");
    await expect(adjust(owner, id, "curto")).rejects.toBeInstanceOf(DomainRuleError);
    expect(await adjust(owner, id)).toEqual({ status: "ENVIADO" });
    expect((await rowOf(id)).clientDecision).toBe("AJUSTE");
    expect(await ownerDb.comment.count({ where: { scriptId: id, visibility: "COMPARTILHADO" } })).toBe(1);
    await expect(approve(owner, id)).rejects.toBeInstanceOf(ConflictError);
    await transitionScript(appDb, admin, id, "RASCUNHO");
    await transitionScript(appDb, admin, id, "ENVIADO");
    expect(await rowOf(id)).toMatchObject({ clientDecision: null, clientDecidedAt: null, clientDecidedById: null });
    expect(await approve(owner, id)).toEqual({ status: "AGUARDANDO_GRAVACAO" });
  });

  it("video sem conteudo ligado: aprovar finaliza, ajuste volta para edicao; com conteudo ligado vale a aprovacao da peca", async () => {
    expect(await approve(owner, await script("AGUARDANDO_APROVACAO"))).toEqual({ status: "FINALIZADO" });
    expect(await adjust(owner, await script("AGUARDANDO_APROVACAO"))).toEqual({ status: "EM_EDICAO" });
    const data = await makePhase2(w.clientA, w.admin.id, w.ownerA.id);
    await expect(approve(owner, await script("AGUARDANDO_APROVACAO", data.contentShared))).rejects.toMatchObject({ code: "NOT_AWAITING" });
  });
});

describe("excluir versao antiga de plano", () => {
  const version = (code: string, n: number) =>
    sys((tx) => tx.servicePlan.create({ data: { code, version: n, name: `Plano ${code} v${n}`, monthlyAmountCents: 1000, monthlyQuota: 4, revisionsPerPiece: 1, approvalDeadlineBusinessDays: 2, scope: "Escopo ficticio", exclusions: "Nada" } }));

  it("apaga so a versao sem assinatura; recusa a mais recente, a que tem assinatura e quem nao e administrador", async () => {
    const code = `versao-${randomUUID().slice(0, 8)}`;
    const [v1, v2, v3] = [await version(code, 1), await version(code, 2), await version(code, 3)];
    await sys((tx) =>
      tx.subscription.create({
        data: { clientId: w.clientB, planId: v2.id, planCode: code, planName: v2.name, planVersion: 2, scopeSnapshot: "x", amountCents: 1000, quota: 4, revisionsPerPiece: 1, approvalDeadlineBusinessDays: 2, startsOn: new Date("2026-11-01T00:00:00Z"), billingDay: 5 },
      }),
    );
    const actor = { userId: w.admin.id, role: "ADMIN" as const, name: "Admin ficticio", email: w.admin.email };
    await expect(previewPlanVersionPurge(appDb, actor, v2.id)).rejects.toMatchObject({ code: "VERSION_IN_USE" });
    await expect(purgePlanVersion(appDb, actor, v2.id, v2.name)).rejects.toMatchObject({ code: "VERSION_IN_USE" });
    await expect(purgePlanVersion(appDb, actor, v3.id, v3.name)).rejects.toThrow();
    const staff = await makeUser("STAFF", "staff-plano");
    await expect(purgePlanVersion(appDb, { ...actor, userId: staff.id, role: "STAFF" }, v1.id, v1.name)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(purgePlanVersion(appDb, actor, v1.id, "nome errado")).rejects.toThrow();
    await previewPlanVersionPurge(appDb, actor, v1.id);
    expect(await ownerDb.servicePlan.count({ where: { code } })).toBe(3);
    await purgePlanVersion(appDb, actor, v1.id, v1.name);
    expect((await ownerDb.servicePlan.findMany({ where: { code }, orderBy: { version: "asc" } })).map((p) => p.version)).toEqual([2, 3]);
    expect(await ownerDb.subscription.count({ where: { planId: v2.id } })).toBe(1);
    expect(await ownerDb.auditLog.count({ where: { action: "plan.version_purged", entityId: v1.id } })).toBe(1);
  });
});

describe("lembrete: enviar agora e quem recebeu", () => {
  const input = (over: Partial<ReminderInput> = {}): ReminderInput => ({ title: "Gravar hoje", message: null, date: civilDate(3), time: "09:00", target: "ROTEIROS", audience: "CLIENT_ALL", repeat: "NENHUMA", ...over });
  const reminder = (id: string) => ownerDb.scheduledReminder.findUniqueOrThrow({ where: { id } });

  it("o de uma vez fica enviado; mostra quem recebeu e quem abriu; cliente e outro cliente nao enviam", async () => {
    const { id } = await createReminder(appDb, admin, input());
    await expect(sendReminderNow(appDb, owner, id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(sendReminderNow(appDb, await ctxOf(w.admin.id, w.clientB), id)).rejects.toBeInstanceOf(NotFoundError);
    const out = await sendReminderNow(appDb, admin, id);
    expect(out.recipients).toBeGreaterThanOrEqual(2);
    expect(await reminder(id)).toMatchObject({ status: "CONCLUIDO", nextRunAt: null, sentCount: 1, lastRecipients: out.recipients });
    await expect(sendReminderNow(appDb, admin, id)).rejects.toMatchObject({ code: "NOT_SCHEDULED" });
    await ownerDb.notification.updateMany({ where: { entityId: id, userId: w.ownerA.id }, data: { readAt: new Date() } });
    const people = (await reminderDeliveries(appDb, admin, [id])).get(id)!;
    expect(people).toHaveLength(out.recipients);
    expect(people.filter((p) => p.readAt)).toHaveLength(1);
    expect((await reminderDeliveries(appDb, await ctxOf(w.admin.id, w.clientB), [id])).size).toBe(0);
    await expect(withTenant(appDb, owner, (s) => s.tx.$queryRaw`SELECT * FROM nexo_reminder_deliveries(ARRAY[${id}]::uuid[])`)).rejects.toThrow();
  });

  it("o que repete continua agendado no mesmo horario e nao sai duas vezes em seguida", async () => {
    const { id } = await createReminder(appDb, admin, input({ repeat: "SEMANAL" }));
    const before = (await reminder(id)).nextRunAt;
    await sendReminderNow(appDb, admin, id);
    expect(await reminder(id)).toMatchObject({ status: "AGENDADO", nextRunAt: before, sentCount: 1 });
    await expect(sendReminderNow(appDb, admin, id)).rejects.toMatchObject({ code: "JUST_SENT" });
    await sendReminderNow(appDb, admin, id, new Date(Date.now() + 120_000));
    expect((await reminder(id)).sentCount).toBe(2);
  });
});
