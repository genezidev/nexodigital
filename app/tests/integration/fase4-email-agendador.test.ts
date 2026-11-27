import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";

// Valores so de teste; o envio real e sempre trocado por uma funcao falsa (nenhuma chamada de rede).
vi.hoisted(() => {
  process.env.RESEND_API_KEY = "re_testtesttesttest1234";
  process.env.EMAIL_FROM = "Nexo <no-reply@teste.test>";
  process.env.APP_URL = "http://localhost:3000";
  process.env.ALLOW_INSECURE_LOCAL_APP_URL = "true";
});

import { resolveTenantContext, type TenantContext } from "@/server/authorization/context";
import { withOwnRows, withTenant } from "@/server/db/scope";
import type { OutgoingEmail } from "@/server/email/mailer";
import { createInvoice, issueInvoice, recordPayment } from "@/server/services/finance";
import { createInvoiceReminders, drainOutbox, enqueueDailyDigests, runDaily } from "@/server/services/email-jobs";
import { loadMyNotifications } from "@/server/services/notifications";
import { getEmailPreferences, setEmailPreferences } from "@/server/services/preferences";
import { appDb, makeUser, makeWorld, ownerDb, type World } from "./helpers/world";
import { makePhase2 } from "./helpers/phase2";

// Avisos por e-mail e tarefas diarias (spec 0005, P5) contra o banco real: fila criada pelo gatilho, preferencias,
// envio sem duplicar, falha com nova tentativa, resumo diario, lembretes de cobranca e isolamento da fila.

let w: World;
let admin: TenantContext;
let owner: TenantContext;
const key = () => `chave-${randomUUID()}`;
const ctxOf = (userId: string, clientId: string) => resolveTenantContext(appDb, { userId, activeClientId: clientId });
const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * 86400000).toISOString().slice(0, 10);

async function invoice(dueOffset: number, amountCents = 50000) {
  const { invoice: inv } = await createInvoice(appDb, admin, {
    kind: "AVULSA",
    competenceYear: 2026,
    competenceMonth: 11,
    description: `Cobranca email ${randomUUID().slice(0, 6)}`,
    amountCents,
    dueOn: iso(dueOffset),
    pixEnabled: true,
    boletoUrl: "https://boletos.exemplo.com.br/abc123",
    idempotencyKey: key(),
  });
  await issueInvoice(appDb, admin, inv.id);
  return inv;
}

const outboxOf = (userId: string) => ownerDb.emailOutbox.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });
const typesOf = async (userId: string) => (await loadMyNotifications(appDb, userId, 50)).items.map((n) => n.type);

function capture() {
  const sent: OutgoingEmail[] = [];
  return { sent, send: async (m: OutgoingEmail) => void sent.push(m) };
}

beforeAll(async () => {
  w = await makeWorld();
  await makePhase2(w.clientA, w.admin.id, w.ownerA.id);
  admin = await ctxOf(w.admin.id, w.clientA);
  owner = await ctxOf(w.ownerA.id, w.clientA);
  // Fila vazia: os testes contam o que ELES colocam (o dono do banco ignora a RLS).
  await ownerDb.$executeRaw`DELETE FROM email_outbox`;
});

describe("e-mail imediato: so cobranca emitida e relatorio publicado", () => {
  it("cobranca emitida cria aviso e e-mail na fila do dono; o colaborador nao recebe nada; aviso comum nao gera e-mail", async () => {
    const inv = await invoice(10);
    expect(await typesOf(w.ownerA.id)).toContain("INVOICE_ISSUED");
    const rows = await outboxOf(w.ownerA.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "IMMEDIATE", status: "PENDING" });
    expect(await outboxOf(w.collabA.id)).toHaveLength(0);
    expect(inv.id).toBeTruthy();

    // Aviso comum (comentario) vai so para o sino: NAO gera e-mail imediato.
    const before = (await outboxOf(w.ownerA.id)).length;
    await ownerDb.notification.create({
      data: { userId: w.ownerA.id, clientId: w.clientA, clientName: "Cliente A", type: "COMMENT_ADDED", title: "Novo comentario", href: "/portal/contents/x" },
    });
    expect((await outboxOf(w.ownerA.id)).length).toBe(before);
  });

  it("quem desligou o e-mail imediato nao entra na fila", async () => {
    const off = await makeUser("USER", "dono-off");
    await ownerDb.clientMember.create({ data: { clientId: w.clientA, userId: off.id, role: "CLIENT_OWNER" } }).catch(() => undefined);
    await setEmailPreferences(appDb, off.id, { emailImmediate: false, emailDigest: true });
    await invoice(10);
    expect((await outboxOf(off.id)).filter((r) => r.kind === "IMMEDIATE")).toHaveLength(0);
  });
});

describe("envio da fila", () => {
  it("envia uma vez so: titulo e link, sem valor; repetir a tarefa nao reenvia", async () => {
    await ownerDb.$executeRaw`DELETE FROM email_outbox`;
    await invoice(10, 98765);
    const cap = capture();
    const r1 = await drainOutbox(appDb, new Date(), cap.send);
    expect(r1.sent).toBeGreaterThanOrEqual(1);
    const mine = cap.sent.filter((m) => m.to === w.ownerA.email);
    expect(mine).toHaveLength(1);
    expect(mine[0].subject).toContain("Nova cobran");
    expect(mine[0].text).not.toContain("987");
    expect(mine[0].text).toContain("http://localhost:3000/portal/finance/");
    const r2 = await drainOutbox(appDb, new Date(), cap.send);
    expect(r2.sent).toBe(0);
    expect(cap.sent.filter((m) => m.to === w.ownerA.email)).toHaveLength(1);
  });

  it("falha do provedor: tenta de novo uma vez e depois desiste, sem lancar erro", async () => {
    await ownerDb.$executeRaw`DELETE FROM email_outbox`;
    await invoice(10);
    const boom = async () => {
      throw new Error("provedor fora do ar com dado secreto");
    };
    const t0 = new Date();
    const r1 = await drainOutbox(appDb, t0, boom);
    expect(r1.retry).toBeGreaterThanOrEqual(1);
    const row1 = (await outboxOf(w.ownerA.id))[0];
    expect(row1.status).toBe("PENDING");
    expect(row1.attempts).toBe(1);
    expect(row1.lastError).toBe("Error"); // so o nome do erro, nunca a mensagem
    // Antes do prazo de nova tentativa nada acontece.
    expect((await drainOutbox(appDb, t0, boom)).retry).toBe(0);
    const r2 = await drainOutbox(appDb, new Date(t0.getTime() + 11 * 60000), boom);
    expect(r2.failed).toBeGreaterThanOrEqual(1);
    expect((await outboxOf(w.ownerA.id))[0].status).toBe("FAILED");
  });

  it("aviso ja lido no sino nao vira e-mail", async () => {
    await ownerDb.$executeRaw`DELETE FROM email_outbox`;
    await invoice(10);
    await ownerDb.notification.updateMany({ where: { userId: w.ownerA.id, readAt: null }, data: { readAt: new Date() } });
    const cap = capture();
    const r = await drainOutbox(appDb, new Date(), cap.send);
    expect(r.skipped).toBeGreaterThanOrEqual(1);
    expect(cap.sent.filter((m) => m.to === w.ownerA.email)).toHaveLength(0);
  });

  it("conta bloqueada nao recebe e-mail", async () => {
    await ownerDb.$executeRaw`DELETE FROM email_outbox`;
    await invoice(10);
    await ownerDb.user.update({ where: { id: w.ownerA.id }, data: { banned: true } });
    try {
      const cap = capture();
      await drainOutbox(appDb, new Date(), cap.send);
      expect(cap.sent.filter((m) => m.to === w.ownerA.email)).toHaveLength(0);
    } finally {
      await ownerDb.user.update({ where: { id: w.ownerA.id }, data: { banned: false } });
    }
  });
});

describe("resumo diario", () => {
  it("um por pessoa por dia, com titulos e sem repetir o que ja foi por e-mail imediato; repetir a tarefa nao duplica", async () => {
    await ownerDb.$executeRaw`DELETE FROM email_outbox`;
    await ownerDb.notification.updateMany({ where: { readAt: null }, data: { readAt: new Date() } }).catch(() => undefined);
    await invoice(10); // vai por e-mail imediato
    // aviso comum nao lido para o dono (cria direto pelo dono do banco)
    await ownerDb.notification.create({
      data: { userId: w.ownerA.id, clientId: w.clientA, clientName: "Cliente A", type: "COMMENT_ADDED", title: "Novo comentario", href: "/portal/contents/x", entityType: "content", entityId: "x" },
    });
    const now = new Date();
    const first = await enqueueDailyDigests(appDb, now);
    expect(first).toBeGreaterThanOrEqual(1);
    expect(await enqueueDailyDigests(appDb, now)).toBe(0); // mesma data: nada novo
    // O banco de teste guarda pessoas de outros arquivos: so o resumo de quem este teste observa fica na fila.
    await ownerDb.$executeRaw`DELETE FROM email_outbox WHERE user_id <> ${w.ownerA.id}::uuid`;
    const cap = capture();
    await drainOutbox(appDb, new Date(), cap.send);
    const digest = cap.sent.filter((m) => m.to === w.ownerA.email && m.subject.includes("aviso"));
    expect(digest).toHaveLength(1);
    expect(digest[0].text).toContain("Novo comentario");
    expect(digest[0].text).not.toContain("Nova cobranca disponivel"); // o imediato nao se repete no resumo
  });

  it("quem desligou o resumo nao entra; quem nao tem aviso novo tambem nao", async () => {
    await ownerDb.$executeRaw`DELETE FROM email_outbox`;
    const off = await makeUser("USER", "resumo-off");
    await setEmailPreferences(appDb, off.id, { emailImmediate: true, emailDigest: false });
    await ownerDb.clientMember.create({ data: { clientId: w.clientA, userId: off.id, role: "CLIENT_COLLABORATOR" } });
    await ownerDb.notification.create({
      data: { userId: off.id, clientId: w.clientA, clientName: "Cliente A", type: "COMMENT_ADDED", title: "Novo comentario", href: "/portal/contents/x" },
    });
    const quiet = await makeUser("USER", "sem-aviso");
    await enqueueDailyDigests(appDb, new Date());
    expect(await outboxOf(off.id)).toHaveLength(0);
    expect(await outboxOf(quiet.id)).toHaveLength(0);
  });
});

describe("lembretes de cobranca", () => {
  it("vence amanha avisa so o dono; repetir no mesmo dia nao duplica", async () => {
    const inv = await invoice(1);
    const created = await createInvoiceReminders(appDb);
    expect(created).toBeGreaterThanOrEqual(1);
    const mine = await ownerDb.notification.findMany({ where: { entityId: inv.id, type: "INVOICE_DUE_SOON" } });
    const who = mine.map((n) => n.userId);
    expect(who).toContain(w.ownerA.id);
    expect(who).not.toContain(w.admin.id);
    expect(who).not.toContain(w.collabA.id);
    expect(mine.every((n) => n.href === `/portal/finance/${inv.id}`)).toBe(true);
    expect(await ownerDb.notification.count({ where: { userId: w.collabA.id, type: "INVOICE_DUE_SOON" } })).toBe(0);
    const total = await ownerDb.notification.count({ where: { entityId: inv.id, type: "INVOICE_DUE_SOON" } });
    expect(await createInvoiceReminders(appDb)).toBe(0);
    expect(await ownerDb.notification.count({ where: { entityId: inv.id, type: "INVOICE_DUE_SOON" } })).toBe(total);
  });

  it("vencida avisa o dono e a agencia; cobranca paga nao avisa", async () => {
    const late = await invoice(-3);
    const paid = await invoice(-3, 20000);
    await recordPayment(appDb, admin, { invoiceId: paid.id, amountCents: 20000, paidOn: iso(0), method: "PIX", idempotencyKey: key() });
    await createInvoiceReminders(appDb);
    const rows = await ownerDb.notification.findMany({ where: { entityId: late.id, type: "INVOICE_OVERDUE" } });
    const who = rows.map((n) => n.userId);
    expect(who).toContain(w.ownerA.id);
    expect(who).toContain(w.admin.id);
    expect(who).not.toContain(w.collabA.id);
    expect(await ownerDb.notification.count({ where: { entityId: paid.id, type: { in: ["INVOICE_OVERDUE", "INVOICE_DUE_SOON"] } } })).toBe(0);
  });

  it("cliente suspenso nao gera lembrete", async () => {
    const inv = await invoice(-2);
    await ownerDb.client.update({ where: { id: w.clientA }, data: { status: "SUSPENDED" } });
    try {
      await createInvoiceReminders(appDb);
      expect(await ownerDb.notification.count({ where: { entityId: inv.id, type: "INVOICE_OVERDUE" } })).toBe(0);
    } finally {
      await ownerDb.client.update({ where: { id: w.clientA }, data: { status: "ACTIVE" } });
    }
  });

  it("a tarefa diaria roda inteira e repetida nao duplica nada", async () => {
    const cap = capture();
    const now = new Date();
    const r1 = await runDaily(appDb, now, cap.send);
    expect(r1.errors).toEqual([]);
    const count = await ownerDb.notification.count();
    const outbox = await ownerDb.emailOutbox.count();
    const r2 = await runDaily(appDb, now, cap.send);
    expect(r2.errors).toEqual([]);
    expect(r2.reminders).toBe(0);
    expect(r2.digests).toBe(0);
    expect(await ownerDb.notification.count()).toBe(count);
    expect(await ownerDb.emailOutbox.count()).toBe(outbox);
  });
});

describe("isolamento", () => {
  it("a fila de e-mail e invisivel e intocavel para o app em nome de pessoa ou de cliente", async () => {
    await invoice(10);
    expect(await ownerDb.emailOutbox.count()).toBeGreaterThan(0);
    const viaTenant = await withTenant(appDb, owner, (s) => s.tx.emailOutbox.count());
    expect(viaTenant).toBe(0);
    const viaOwn = await withOwnRows(appDb, w.ownerA.id, (tx) => tx.emailOutbox.count());
    expect(viaOwn).toBe(0);
    await expect(withTenant(appDb, owner, (s) => s.tx.emailOutbox.updateMany({ data: { status: "SENT" } }))).resolves.toMatchObject({ count: 0 });
    await expect(
      withTenant(appDb, owner, (s) => s.tx.$executeRaw`INSERT INTO email_outbox (user_id, kind, dedup_key) VALUES (${w.ownerA.id}::uuid, 'DIGEST', 'x')`),
    ).rejects.toThrow();
  });

  it("preferencias: cada pessoa so enxerga e muda as proprias", async () => {
    await setEmailPreferences(appDb, w.ownerA.id, { emailImmediate: false, emailDigest: false });
    expect(await getEmailPreferences(appDb, w.ownerA.id)).toEqual({ emailImmediate: false, emailDigest: false });
    expect(await getEmailPreferences(appDb, w.collabA.id)).toEqual({ emailImmediate: true, emailDigest: true });
    const seenByOther = await withOwnRows(appDb, w.collabA.id, (tx) => tx.notificationPreference.findMany({ where: { userId: w.ownerA.id } }));
    expect(seenByOther).toHaveLength(0);
    // nao consegue gravar a preferencia de outra pessoa
    await expect(
      withOwnRows(appDb, w.collabA.id, (tx) => tx.notificationPreference.create({ data: { userId: w.admin.id, emailImmediate: false, emailDigest: false } })),
    ).rejects.toThrow();
    await setEmailPreferences(appDb, w.ownerA.id, { emailImmediate: true, emailDigest: true });
  });
});
