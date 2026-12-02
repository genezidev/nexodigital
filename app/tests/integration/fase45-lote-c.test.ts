import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { resolveTenantContext, systemContextForAdmin, type TenantContext } from "@/server/authorization/context";
import { withSystem } from "@/server/db/scope";
import { ForbiddenError, NotFoundError } from "@/server/errors";
import type { Actor } from "@/server/services/access";
import { createContract } from "@/server/services/contracts";
import { runDaily } from "@/server/services/email-jobs";
import { createInvoice, issueInvoice, recordPayment, reversePayment } from "@/server/services/finance";
import { createImprovement } from "@/server/services/improvements";
import { createLinkPage } from "@/server/services/links";
import { addDecision, addTask, createMeeting, setMeetingStatus } from "@/server/services/meetings";
import { createAccount, recordMetric } from "@/server/services/metrics";
import { createPlan, editPlan } from "@/server/services/planning";
import { previewClientPurge, previewPlanPurge, purgeClient, purgePlan, purgeSubscription } from "@/server/services/purge";
import { createReport } from "@/server/services/reports";
import { civilDate } from "./helpers/dates";
import { makePhase2, makePlan, makeStaffAssigned, sys, type Phase2Data } from "./helpers/phase2";
import { addMember, appDb, makeUser, makeWorld, ownerDb, type World } from "./helpers/world";

// Fase 4.5, lote C: excluir DEFINITIVAMENTE cliente, plano e assinatura (so ADMIN, digitando o nome, com copia no banco) e editar plano.
// O que se prova: sai tudo o que e do alvo, nada do que e de outro, o ensaio nao apaga, e fora da exclusao o historico continua intocavel.

const ctxOf = (userId: string, clientId: string) => resolveTenantContext(appDb, { userId, activeClientId: clientId });

/** Toda tabela do banco que tem client_id: uma tabela nova entra sozinha na conferencia. */
async function tenantTables(): Promise<string[]> {
  const rows = await ownerDb.$queryRaw<{ t: string }[]>`SELECT table_name::text AS t FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'client_id' ORDER BY 1`;
  return rows.map((r) => r.t);
}

async function countsOf(clientId: string): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const t of await tenantTables()) {
    const [row] = await ownerDb.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM "${t}" WHERE client_id = '${clientId}'`);
    out[t] = row.n;
  }
  return out;
}

let w: World;
let p2: Phase2Data;
let admin: TenantContext;
let adminActor: Actor;
let nameA: string;

async function newInvoice(ctx: TenantContext, subscriptionId?: string) {
  const { invoice } = await createInvoice(appDb, ctx, {
    kind: subscriptionId ? "MENSALIDADE" : "AVULSA",
    ...(subscriptionId ? { subscriptionId } : {}),
    competenceYear: 2026,
    competenceMonth: 11,
    description: `Cobranca ${randomUUID().slice(0, 6)}`,
    amountCents: 100000,
    dueOn: civilDate(10),
    boletoUrl: "https://boletos.exemplo.com.br/abc",
    idempotencyKey: randomUUID(),
  });
  await issueInvoice(appDb, ctx, invoice.id);
  const paid = await recordPayment(appDb, ctx, { invoiceId: invoice.id, amountCents: 100000, paidOn: civilDate(0), method: "PIX", idempotencyKey: randomUUID() });
  return { invoiceId: invoice.id, paymentId: paid.paymentId, receipt: paid.receipt! };
}

/** Um pouco de tudo o que um cliente acumula, alem das tabelas da fase 2. */
async function fill(ctx: TenantContext) {
  const inv = await newInvoice(ctx);
  await reversePayment(appDb, ctx, inv.paymentId, "estorno de teste para ter par", randomUUID());
  await createContract(appDb, ctx, { title: "Contrato", documentUrl: "https://docs.exemplo.com.br/c.pdf" });
  await createReport(appDb, ctx, { kind: "MENSAL", title: "Relatorio", periodStart: "2026-10-01", periodEnd: "2026-10-31", summary: "resumo" });
  const account = (await createAccount(appDb, ctx, { network: "INSTAGRAM", handle: `@c${randomUUID().slice(0, 8)}` })).id;
  await recordMetric(appDb, ctx, { accountId: account, metricKey: "VISUALIZACOES", origin: "TOTAL", periodStart: "2026-10-01", periodEnd: "2026-10-31", value: 10, source: "Instagram Insights" } as never);
  await createLinkPage(appDb, ctx, { title: "Pagina", url: `https://links.exemplo.com.br/${randomUUID()}` });
  await createImprovement(appDb, ctx, { category: "BONUS", title: "Melhoria", description: "d", occurredOn: "2026-11-20" });
  const meeting = (await createMeeting(appDb, ctx, { title: "Reuniao", date: civilDate(-3), time: "10:00", timezone: "America/Maceio", participants: [] } as never)).id;
  await setMeetingStatus(appDb, ctx, meeting, { to: "REALIZADA" });
  await addDecision(appDb, ctx, meeting, "decisao");
  await addTask(appDb, ctx, meeting, { title: "tarefa", ownerSide: "AGENCIA" });
}

beforeAll(async () => {
  w = await makeWorld();
  p2 = await makePhase2(w.clientA, w.admin.id, w.ownerA.id);
  await makePhase2(w.clientB, w.admin.id, w.ownerB.id);
  admin = await ctxOf(w.admin.id, w.clientA);
  adminActor = { userId: w.admin.id, role: "ADMIN", name: "Admin", email: w.admin.email };
  await fill(admin);
  await fill(await ctxOf(w.admin.id, w.clientB));
  nameA = (await ownerDb.client.findUniqueOrThrow({ where: { id: w.clientA } })).name;
}, 60_000);

describe("editar plano", () => {
  it("muda o catalogo e nao muda a assinatura ja contratada; codigo e versao o banco recusa; so ADMIN", async () => {
    const plan = await createPlan(appDb, adminActor, { code: `edit-${randomUUID().slice(0, 8)}`, name: "Antes", monthlyAmountCents: 100, monthlyQuota: 4, revisionsPerPiece: 1, approvalDeadlineBusinessDays: 2, scope: "s", exclusions: "" });
    const sub = await sys((tx) => tx.subscription.create({ data: { clientId: w.clientB, planId: plan.id, planCode: plan.code, planName: "Antes", planVersion: 1, scopeSnapshot: "s", amountCents: 100, quota: 4, revisionsPerPiece: 1, approvalDeadlineBusinessDays: 2, startsOn: new Date("2026-11-01"), billingDay: 5, status: "ENCERRADA" } }));
    const after = await editPlan(appDb, adminActor, plan.id, { name: "Depois", monthlyAmountCents: 999, monthlyQuota: 8, revisionsPerPiece: 3, approvalDeadlineBusinessDays: 5, scope: "novo", exclusions: "x" });
    expect(after).toMatchObject({ id: plan.id, code: plan.code, version: 1, name: "Depois", monthlyAmountCents: 999 });
    expect(await ownerDb.subscription.findUniqueOrThrow({ where: { id: sub.id } })).toMatchObject({ planName: "Antes", amountCents: 100, quota: 4 });
    await expect(sys((tx) => tx.$executeRawUnsafe(`UPDATE service_plans SET code = 'outro' WHERE id = '${plan.id}'`))).rejects.toThrow(/nao mudam/);
    const staff = await makeStaffAssigned(w.clientA, "staff-plano");
    await expect(editPlan(appDb, { ...adminActor, userId: staff.id, role: "STAFF" }, plan.id, { name: "x", monthlyAmountCents: 1, monthlyQuota: 1, revisionsPerPiece: 0, approvalDeadlineBusinessDays: 0, scope: "x", exclusions: "" })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("excluir assinatura", () => {
  it("leva ciclos, pecas e cobrancas dela; contratos e relatorios do cliente ficam; o numero de recibo nao volta a ser usado", async () => {
    const own = await makePhase2(w.clientB, w.admin.id, w.ownerB.id).catch(() => null);
    expect(own).toBeNull(); // so uma assinatura ativa por cliente: o cenario usa uma cliente nova
    const client = (await ownerDb.client.create({ data: { name: "Cliente Assinatura", slug: `assin-${randomUUID().slice(0, 8)}` } })).id;
    const owner = await makeUser("USER", "dono-assin");
    await addMember(client, owner.id, "CLIENT_OWNER");
    const data = await makePhase2(client, w.admin.id, owner.id);
    const ctx = await ctxOf(w.admin.id, client);
    await fill(ctx);
    const linked = await sys((tx) => tx.script.create({ data: { clientId: client, contentId: data.contentShared, title: "Roteiro da peca", status: "RASCUNHO" } }));
    const monthly = await newInvoice(ctx, data.subscriptionId); // a ultima emitida: o maior numero de recibo
    const before = await countsOf(client);

    await expect(purgeSubscription(appDb, adminActor, ctx, data.subscriptionId, "nome errado")).rejects.toMatchObject({ code: "CONFIRM_MISMATCH" });
    await expect(purgeSubscription(appDb, adminActor, admin, data.subscriptionId, nameA)).rejects.toBeInstanceOf(NotFoundError); // assinatura de outro cliente
    expect(await countsOf(client)).toEqual(before);

    await purgeSubscription(appDb, adminActor, ctx, data.subscriptionId, "Cliente Assinatura");
    const after = await countsOf(client);
    for (const t of ["subscriptions", "editorial_cycles", "contents", "content_versions", "approvals"]) expect(after[t], t).toBe(0);
    expect(after.invoices).toBe(before.invoices - 1);
    expect(after.contracts).toBe(before.contracts);
    expect(after.reports).toBe(before.reports);
    expect(after.meetings).toBe(before.meetings);
    expect(await ownerDb.script.findUnique({ where: { id: linked.id } })).toBeNull();
    expect(after.scripts).toBe(before.scripts - 1); // roteiros soltos (sem peca) sao do cliente e ficam; o da peca saiu
    expect(await ownerDb.payment.findUnique({ where: { id: monthly.paymentId } })).toBeNull();
    const next = await newInvoice(ctx);
    expect(next.receipt).not.toBe(monthly.receipt);
    expect(Number(next.receipt.split("/")[0].replace(/\D/g, ""))).toBeGreaterThan(Number(monthly.receipt.split("/")[0].replace(/\D/g, "")));
    const log = await ownerDb.auditLog.findFirstOrThrow({ where: { action: "subscription.purged", entityId: data.subscriptionId } });
    expect(log.clientId).toBe(client);
  });
});

describe("excluir plano", () => {
  it("leva todas as versoes e as assinaturas de todos os clientes que o usam; os outros planos ficam; o ensaio nao apaga", async () => {
    const plan = await makePlan("apagar");
    const v2 = await sys((tx) => tx.servicePlan.create({ data: { code: plan.code, version: 2, name: "Plano apagavel", monthlyAmountCents: 1, monthlyQuota: 1, revisionsPerPiece: 0, approvalDeadlineBusinessDays: 0, scope: "s" } }));
    const clients: string[] = [];
    for (const [i, planId] of [plan.id, v2.id].entries()) {
      const id = (await ownerDb.client.create({ data: { name: `Usa Plano ${i}`, slug: `usa-${randomUUID().slice(0, 8)}` } })).id;
      await makePhase2(id, w.admin.id, (await makeUser("USER", "dono-plano")).id, planId);
      clients.push(id);
    }
    const untouched = await countsOf(w.clientB);
    const preview = await previewPlanPurge(appDb, adminActor, plan.id);
    expect(preview.name).toBe("Plano apagavel");
    expect(preview.clients.map((c) => c.name)).toEqual(["Usa Plano 0", "Usa Plano 1"]);
    expect(await ownerDb.servicePlan.count({ where: { code: plan.code } })).toBe(2);
    expect((await countsOf(clients[0])).contents).toBeGreaterThan(0);

    await expect(purgePlan(appDb, adminActor, plan.id, plan.name)).rejects.toMatchObject({ code: "CONFIRM_MISMATCH" }); // vale o nome da versao mais recente
    await purgePlan(appDb, adminActor, plan.id, "Plano apagavel");
    expect(await ownerDb.servicePlan.count({ where: { code: plan.code } })).toBe(0);
    for (const id of clients) {
      const c = await countsOf(id);
      expect([c.subscriptions, c.editorial_cycles, c.contents]).toEqual([0, 0, 0]);
      expect(await ownerDb.client.findUnique({ where: { id } })).not.toBeNull();
    }
    expect(await countsOf(w.clientB)).toEqual(untouched);
  });
});

describe("excluir cliente", () => {
  it("so o ADMIN, com o nome certo; o ensaio mostra os numeros e nao apaga nada", async () => {
    const before = await countsOf(w.clientA);
    for (const t of ["payments", "invoices", "contracts", "reports", "metric_snapshots", "link_pages", "improvements", "meetings", "meeting_tasks", "contents", "approvals", "assets", "client_members", "audit_logs"]) {
      expect(before[t], t).toBeGreaterThan(0);
    }
    const staff = await makeStaffAssigned(w.clientB, "staff-nao-apaga");
    await expect(purgeClient(appDb, { ...adminActor, userId: staff.id, role: "STAFF" }, w.clientA, nameA)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(purgeClient(appDb, { ...adminActor, userId: w.ownerA.id, role: "USER" }, w.clientA, nameA)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(purgeClient(appDb, adminActor, w.clientA, `${nameA} x`)).rejects.toMatchObject({ code: "CONFIRM_MISMATCH" });
    const preview = await previewClientPurge(appDb, adminActor, w.clientA);
    expect(preview.name).toBe(nameA);
    expect(preview.items.map((i) => i.label)).toEqual(expect.arrayContaining(["Cobranças", "Pagamentos e estornos", "Contratos", "Peças de conteúdo", "Contas de acesso apagadas"]));
    expect(await countsOf(w.clientA)).toEqual(before);
  });

  it("o banco confere de novo: sem escopo de sistema, sem ser ADMIN ou com o nome errado a funcao recusa; o app nao le a copia nem forja a liberacao", async () => {
    const call = (actor: string, name: string) => `SELECT nexo_purge_client('${w.clientA}', '${actor}', '${name}', false)`;
    await expect(appDb.$queryRawUnsafe(call(w.admin.id, nameA))).rejects.toThrow(/so o administrador/);
    const sysAdmin = await systemContextForAdmin(appDb, w.admin.id);
    await expect(withSystem(appDb, sysAdmin, (tx) => tx.$queryRawUnsafe(call(w.ownerA.id, nameA)))).rejects.toThrow(/so o administrador/);
    await expect(withSystem(appDb, sysAdmin, (tx) => tx.$queryRawUnsafe(call(w.admin.id, "errado")))).rejects.toThrow(/nome nao confere/);
    for (const sql of ["SELECT * FROM purge_snapshots", "INSERT INTO purge_marks (txid) VALUES (txid_current())", "UPDATE receipt_counters SET last_seq = 0", "DELETE FROM invoices", "DELETE FROM payments", "DELETE FROM audit_logs", "DELETE FROM clients"]) {
      await expect(withSystem(appDb, sysAdmin, (tx) => tx.$executeRawUnsafe(sql)), sql).rejects.toThrow(/permission denied|permissão negada/i);
    }
  });

  it("apaga tudo o que e do cliente, inclusive financeiro e contas de acesso; o outro cliente fica identico; sobra a copia e um registro sem dados", async () => {
    const other = await countsOf(w.clientB);
    const shared = await makeUser("USER", "pessoa-dois-clientes");
    await addMember(w.clientA, shared.id, "CLIENT_COLLABORATOR");
    await addMember(w.clientB, shared.id, "CLIENT_COLLABORATOR");
    // pessoa que so participa do cliente excluido, mas deixou historico em outro: nao da para apagar a conta, entao e anonimizada
    const trace = await makeUser("USER", "pessoa-com-historico");
    await addMember(w.clientA, trace.id, "CLIENT_COLLABORATOR");
    const otherContent = await ownerDb.content.findFirstOrThrow({ where: { clientId: w.clientB }, select: { id: true } });
    await sys((tx) => tx.comment.create({ data: { clientId: w.clientB, contentId: otherContent.id, authorId: trace.id, body: "historico", visibility: "COMPARTILHADO" } }));
    const otherNow = await countsOf(w.clientB);

    await purgeClient(appDb, adminActor, w.clientA, nameA);

    expect(await ownerDb.client.findUnique({ where: { id: w.clientA } })).toBeNull();
    const left = await countsOf(w.clientA);
    expect(Object.entries(left).filter(([, n]) => n > 0)).toEqual([]);
    for (const gone of [w.ownerA.id, w.collabA.id]) expect(await ownerDb.user.findUnique({ where: { id: gone } }), gone).toBeNull();
    for (const kept of [w.admin.id, w.staffAssignedA.id, w.ownerB.id, shared.id]) expect(await ownerDb.user.findUnique({ where: { id: kept } }), kept).not.toBeNull();
    expect(await countsOf(w.clientB)).toEqual(otherNow);
    expect(otherNow.client_members).toBe(other.client_members + 1);
    const anon = await ownerDb.user.findUniqueOrThrow({ where: { id: trace.id } });
    expect(anon).toMatchObject({ name: "Pessoa removida", banned: true });
    expect(anon.email).not.toBe(trace.email);
    expect(await ownerDb.account.count({ where: { userId: trace.id } })).toBe(0);

    const snap = await ownerDb.purgeSnapshot.findFirstOrThrow({ where: { kind: "client", entityId: w.clientA } });
    const data = snap.data as Record<string, { id: string; name?: string }[]>;
    expect(data.clients[0].name).toBe(nameA);
    expect(data.payments.length).toBeGreaterThanOrEqual(2);
    expect(data.contents.some((c) => c.id === p2.contentShared)).toBe(true);
    expect(snap.expiresAt.getTime()).toBeGreaterThan(Date.now() + 13 * 86_400_000);

    const log = await ownerDb.auditLog.findFirstOrThrow({ where: { action: "client.purged", entityId: w.clientA } });
    expect(log.clientId).toBeNull();
    expect(JSON.stringify(log.diff)).not.toContain(nameA);
    await expect(purgeClient(appDb, adminActor, w.clientA, nameA)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("depois da exclusao o historico continua intocavel, ate para o dono do banco", async () => {
    await expect(sys((tx) => tx.$executeRawUnsafe("DELETE FROM payments"))).rejects.toThrow(/nao se altera nem se apaga/);
    await expect(sys((tx) => tx.$executeRawUnsafe("DELETE FROM audit_logs"))).rejects.toThrow(/append-only/);
    await expect(sys((tx) => tx.$executeRawUnsafe("DELETE FROM invoices"))).rejects.toThrow();
    expect(await ownerDb.purgeMark.count()).toBe(0);
  });

  it("a tarefa diaria apaga a copia so depois de vencida", async () => {
    const where = { kind: "client", entityId: w.clientA };
    expect((await runDaily(appDb, new Date(), async () => {})).errors).toEqual([]);
    expect(await ownerDb.purgeSnapshot.count({ where })).toBe(1);
    // pedir uma data futura nao antecipa nada: vale o relogio do banco
    expect((await runDaily(appDb, new Date(Date.now() + 15 * 86_400_000), async () => {})).errors).toEqual([]);
    expect(await ownerDb.purgeSnapshot.count({ where })).toBe(1);
    await ownerDb.purgeSnapshot.updateMany({ where, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await runDaily(appDb, new Date(), async () => {})).errors).toEqual([]);
    expect(await ownerDb.purgeSnapshot.count({ where })).toBe(0);
  });
});
