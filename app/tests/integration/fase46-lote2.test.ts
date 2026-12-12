import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { resolveTenantContext, type TenantContext } from "@/server/authorization/context";
import { withTenant } from "@/server/db/scope";
import { ForbiddenError, NotFoundError } from "@/server/errors";
import { createContract, updateContract } from "@/server/services/contracts";
import { createInvoice, issueInvoice, recordPayment, reversePayment } from "@/server/services/finance";
import { addImprovementEvidence, createImprovement } from "@/server/services/improvements";
import { createLinkButton, createLinkPage, recordLinkMetric } from "@/server/services/links";
import { addTask, createMeeting } from "@/server/services/meetings";
import { createAccount, recordMetric } from "@/server/services/metrics";
import { previewItemPurge, purgeItem } from "@/server/services/purge";
import { createReminder, sendReminderNow } from "@/server/services/reminders";
import { civilDate } from "./helpers/dates";
import { makeStaffAssigned } from "./helpers/phase2";
import { appDb, makeWorld, ownerDb, type World } from "./helpers/world";

// Spec 0011, lote 2: excluir de vez lembrete, reuniao, melhoria, numeros, paginas e botoes de link, cobranca e contrato.

let w: World;
let admin: TenantContext;
let adminB: TenantContext;
let actor: { userId: string; role: "ADMIN"; name: string; email: string };
const ctxOf = (userId: string, clientId: string) => resolveTenantContext(appDb, { userId, activeClientId: clientId });
const key = () => randomUUID();
const preview = (kind: string, id: string, ctx = admin) => previewItemPurge(appDb, actor, ctx, kind, id);
const purge = (kind: string, id: string, confirm = "", ctx = admin) => purgeItem(appDb, actor, ctx, kind, id, confirm);
const audit = (action: string, id: string) => ownerDb.auditLog.findMany({ where: { action, entityId: id } });
const copies = async (id: string) => Number((await ownerDb.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM purge_snapshots WHERE kind = 'item' AND entity_id = ${id}::uuid`)[0].n);

beforeAll(async () => {
  w = await makeWorld();
  admin = await ctxOf(w.admin.id, w.clientA);
  adminB = await ctxOf(w.admin.id, w.clientB);
  actor = { userId: w.admin.id, role: "ADMIN", name: "Admin ficticio", email: w.admin.email };
});

describe("excluir itens simples", () => {
  it("lembrete: sai com os avisos do sino que ele mandou; a auditoria guarda so a contagem", async () => {
    const { id } = await createReminder(appDb, admin, { title: "Titulo secreto do lembrete", message: null, date: civilDate(3), time: "09:00", target: "ROTEIROS", audience: "CLIENT_ALL", repeat: "NENHUMA" });
    await sendReminderNow(appDb, admin, id);
    expect(await ownerDb.notification.count({ where: { entityId: id } })).toBeGreaterThan(0);
    const dry = await preview("reminder", id);
    expect(dry.items).toEqual([{ label: "Lembretes", count: 1 }]);
    expect(dry.word).toBeUndefined();
    expect(await ownerDb.scheduledReminder.count({ where: { id } })).toBe(1); // o ensaio nao apagou nada
    await purge("reminder", id);
    expect(await ownerDb.scheduledReminder.count({ where: { id } })).toBe(0);
    expect(await ownerDb.notification.count({ where: { entityId: id } })).toBe(0);
    expect(await copies(id)).toBe(1);
    const [row] = await audit("reminder.purged", id);
    expect(row.clientId).toBe(w.clientA);
    expect(JSON.stringify(row.diff)).not.toContain("Titulo secreto");
  });

  it("reuniao: sai com as tarefas; melhoria: sai com as evidencias", async () => {
    const m = await createMeeting(appDb, admin, { title: "Reuniao para excluir", date: civilDate(5), time: "10:00", timezone: "America/Maceio" });
    await addTask(appDb, admin, m.id, { title: "Tarefa da reuniao", ownerSide: "CLIENTE" });
    expect((await preview("meeting", m.id)).items).toEqual(expect.arrayContaining([{ label: "Reuniões", count: 1 }, { label: "Tarefas de reunião", count: 1 }]));
    await purge("meeting", m.id);
    expect(await ownerDb.meeting.count({ where: { id: m.id } })).toBe(0);
    expect(await ownerDb.meetingTask.count({ where: { meetingId: m.id } })).toBe(0);

    const i = await createImprovement(appDb, admin, { category: "BONUS", title: "Melhoria para excluir", description: "d", occurredOn: civilDate(-1) });
    await addImprovementEvidence(appDb, admin, i.id, { url: "https://exemplo.com.br/prova", label: "Prova" });
    expect((await preview("improvement", i.id)).items).toEqual(expect.arrayContaining([{ label: "Melhorias", count: 1 }, { label: "Evidências", count: 1 }]));
    await purge("improvement", i.id);
    expect(await ownerDb.improvement.count({ where: { id: i.id } })).toBe(0);
    expect(await ownerDb.improvementEvidence.count({ where: { improvementId: i.id } })).toBe(0);
  });

  it("numero de indicador: leva a cadeia de correcoes; o canal fica", async () => {
    const account = await createAccount(appDb, admin, { network: "INSTAGRAM", handle: `@lote2-${randomUUID().slice(0, 6)}` });
    const base = { accountId: account.id, metricKey: "SEGUIDORES", origin: "NAO_INFORMADO" as const, periodStart: civilDate(-1), periodEnd: civilDate(-1), source: "Teste" };
    await recordMetric(appDb, admin, { ...base, value: 100 });
    await recordMetric(appDb, admin, { ...base, value: 120 });
    const rows = await ownerDb.metricSnapshot.findMany({ where: { accountId: account.id }, orderBy: { revision: "asc" } });
    expect(rows).toHaveLength(2);
    expect((await preview("metric", rows[0].id)).items).toEqual([{ label: "Números de indicadores", count: 2 }]);
    await purge("metric", rows[1].id);
    expect(await ownerDb.metricSnapshot.count({ where: { accountId: account.id } })).toBe(0);
    expect(await ownerDb.socialAccount.count({ where: { id: account.id } })).toBe(1);
  });

  it("botao leva os cliques dele; pagina leva botoes e numeros; numero de link leva a cadeia", async () => {
    const page = await createLinkPage(appDb, admin, { title: "Pagina para excluir", url: `https://links.exemplo.com.br/${randomUUID().slice(0, 8)}` });
    const button = await createLinkButton(appDb, admin, { pageId: page.id, label: "Botao A", destinationUrl: "https://exemplo.com.br/a" });
    const other = await createLinkButton(appDb, admin, { pageId: page.id, label: "Botao B", destinationUrl: "https://exemplo.com.br/b" });
    const period = { periodStart: civilDate(-30), periodEnd: civilDate(-1), source: "Teste" };
    await recordLinkMetric(appDb, admin, { pageId: page.id, buttonId: button.id, metricKey: "CLIQUES", value: 10, ...period });
    await recordLinkMetric(appDb, admin, { pageId: page.id, buttonId: other.id, metricKey: "CLIQUES", value: 20, ...period });
    await recordLinkMetric(appDb, admin, { pageId: page.id, metricKey: "VISITAS", value: 50, ...period });
    await recordLinkMetric(appDb, admin, { pageId: page.id, metricKey: "VISITAS", value: 60, ...period });

    const visits = await ownerDb.linkMetric.findMany({ where: { pageId: page.id, buttonId: null }, orderBy: { revision: "asc" } });
    expect(visits).toHaveLength(2);
    await purge("link_metric", visits[1].id);
    expect(await ownerDb.linkMetric.count({ where: { pageId: page.id, buttonId: null } })).toBe(0);

    await purge("link_button", button.id);
    expect(await ownerDb.linkButton.count({ where: { id: button.id } })).toBe(0);
    expect(await ownerDb.linkMetric.count({ where: { buttonId: button.id } })).toBe(0);
    expect(await ownerDb.linkButton.count({ where: { id: other.id } })).toBe(1);

    expect((await preview("link_page", page.id)).items).toEqual(expect.arrayContaining([{ label: "Páginas de links", count: 1 }, { label: "Botões de link", count: 1 }, { label: "Números de links", count: 1 }]));
    await purge("link_page", page.id);
    expect(await ownerDb.linkPage.count({ where: { id: page.id } })).toBe(0);
    expect(await ownerDb.linkButton.count({ where: { pageId: page.id } })).toBe(0);
    expect(await ownerDb.linkMetric.count({ where: { pageId: page.id } })).toBe(0);
  });
});

describe("cobranca e contrato: pedem a palavra quando ha dinheiro ou envio", () => {
  const newInvoice = (over: Partial<Parameters<typeof createInvoice>[2]> = {}) =>
    createInvoice(appDb, admin, { kind: "AVULSA", competenceYear: 2026, competenceMonth: 11, description: "Cobranca para excluir", amountCents: 5000, dueOn: civilDate(10), boletoUrl: "https://boletos.exemplo.com.br/x1", idempotencyKey: key(), ...over }).then((r) => r.invoice);

  it("rascunho sem pagamento sai com um clique", async () => {
    const inv = await newInvoice();
    expect((await preview("invoice", inv.id)).word).toBeUndefined();
    await purge("invoice", inv.id);
    expect(await ownerDb.invoice.count({ where: { id: inv.id } })).toBe(0);
  });

  it("com pagamento e estorno: exige EXCLUIR, apaga tudo e guarda o numero do recibo", async () => {
    const inv = await newInvoice({ description: "Cobranca paga" });
    await issueInvoice(appDb, admin, inv.id);
    const pay = await recordPayment(appDb, admin, { invoiceId: inv.id, amountCents: 5000, paidOn: civilDate(0), method: "PIX", idempotencyKey: key() });
    await reversePayment(appDb, admin, pay.paymentId, "Pagamento lancado por engano", key());
    const dry = await preview("invoice", inv.id);
    expect(dry.word).toBe("EXCLUIR");
    expect(dry.items).toEqual(expect.arrayContaining([{ label: "Cobranças", count: 1 }, { label: "Pagamentos e estornos", count: 2 }]));
    const before = (await ownerDb.$queryRaw<{ seq: number | null }[]>`SELECT max(receipt_seq) AS seq FROM payments WHERE invoice_id = ${inv.id}::uuid`)[0].seq;
    await expect(purge("invoice", inv.id, "")).rejects.toMatchObject({ code: "CONFIRM_MISMATCH" });
    await expect(purge("invoice", inv.id, "excluir tudo")).rejects.toMatchObject({ code: "CONFIRM_MISMATCH" });
    expect(await ownerDb.invoice.count({ where: { id: inv.id } })).toBe(1);
    await purge("invoice", inv.id, "EXCLUIR");
    expect(await ownerDb.invoice.count({ where: { id: inv.id } })).toBe(0);
    expect(await ownerDb.payment.count({ where: { invoiceId: inv.id } })).toBe(0);
    if (before !== null) {
      const counter = await ownerDb.receiptCounter.findFirst({ where: { year: new Date().getFullYear() } });
      expect(counter?.lastSeq ?? 0).toBeGreaterThanOrEqual(before);
    }
    expect(await copies(inv.id)).toBe(1);
  });

  it("contrato em rascunho sai com um clique; compartilhado ou enviado pede EXCLUIR e leva as versoes", async () => {
    const draft = await createContract(appDb, admin, { title: "Contrato rascunho", documentUrl: "https://docs.exemplo.com.br/c1" });
    expect((await preview("contract", draft.id)).word).toBeUndefined();
    await purge("contract", draft.id);
    expect(await ownerDb.contract.count({ where: { id: draft.id } })).toBe(0);

    const shared = await createContract(appDb, admin, { title: "Contrato compartilhado", documentUrl: "https://docs.exemplo.com.br/c2" });
    await updateContract(appDb, admin, shared.id, { status: "ENVIADO", visibility: "COMPARTILHADO" });
    const dry = await preview("contract", shared.id);
    expect(dry.word).toBe("EXCLUIR");
    expect(dry.items).toEqual(expect.arrayContaining([{ label: "Contratos", count: 1 }, { label: "Versões de contrato", count: 1 }]));
    await expect(purge("contract", shared.id, "")).rejects.toMatchObject({ code: "CONFIRM_MISMATCH" });
    await purge("contract", shared.id, "EXCLUIR");
    expect(await ownerDb.contract.count({ where: { id: shared.id } })).toBe(0);
    expect(await ownerDb.contractVersion.count({ where: { contractId: shared.id } })).toBe(0);
  });
});

describe("limites", () => {
  it("so o administrador; o item precisa ser do cliente da tela; tipo desconhecido e id malformado sao 404", async () => {
    const { id } = await createReminder(appDb, admin, { title: "Limites", message: null, date: civilDate(4), time: "09:00", target: "ROTEIROS", audience: "CLIENT_ALL", repeat: "NENHUMA" });
    const staff = await makeStaffAssigned(w.clientA, "staff-lote2");
    await expect(previewItemPurge(appDb, { ...actor, userId: staff.id, role: "STAFF" } as never, admin, "reminder", id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(purgeItem(appDb, { ...actor, userId: staff.id, role: "STAFF" } as never, admin, "reminder", id, "")).rejects.toBeInstanceOf(ForbiddenError);
    await expect(preview("reminder", id, adminB)).rejects.toBeInstanceOf(NotFoundError);
    await expect(purge("reminder", id, "", adminB)).rejects.toBeInstanceOf(NotFoundError);
    await expect(preview("reminder", randomUUID())).rejects.toBeInstanceOf(NotFoundError);
    await expect(preview("client", id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(preview("reminder", "nao-e-uuid")).rejects.toBeInstanceOf(NotFoundError);
    // Uma reuniao nao e apagada pelo caminho de lembrete (o tipo importa).
    const m = await createMeeting(appDb, admin, { title: "Outra", date: civilDate(6), time: "10:00", timezone: "America/Maceio" });
    await expect(preview("reminder", m.id)).rejects.toBeInstanceOf(NotFoundError);
    expect(await ownerDb.scheduledReminder.count({ where: { id } })).toBe(1);
    // Pelo banco, sem passar pelo servico, o papel do app sem contexto de sistema nao apaga.
    await expect(withTenant(appDb, admin, (s) => s.tx.$queryRaw`SELECT nexo_purge_item('reminder', ${w.clientA}::uuid, ${id}::uuid, ${w.admin.id}::uuid, '', false)`)).rejects.toThrow();
    expect(await ownerDb.scheduledReminder.count({ where: { id } })).toBe(1);
  });

  it("relatorios publicados guardam o proprio retrato: nenhuma ligacao com indicadores ou links", async () => {
    const links = await ownerDb.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM pg_constraint c
       WHERE c.contype = 'f' AND c.conrelid::regclass::text IN ('reports', 'report_versions')
         AND c.confrelid::regclass::text IN ('metric_snapshots', 'link_metrics', 'link_pages', 'link_buttons')`;
    expect(Number(links[0].n)).toBe(0);
  });
});
