import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { resolveTenantContext, type TenantContext } from "@/server/authorization/context";
import { withTenant } from "@/server/db/scope";
import { ConflictError, ForbiddenError, NotFoundError } from "@/server/errors";
import {
  cancelInvoice,
  createInvoice,
  createMonthlyInvoice,
  editInvoice,
  issueInvoice,
  loadAgencySettings,
  loadFinanceOverview,
  loadInvoiceDetail,
  loadInvoicePix,
  loadInvoices,
  loadReceipt,
  previewMonthlyInvoice,
  recordPayment,
  reversePayment,
  saveAgencySettings,
  setStaffFinanceAccess,
} from "@/server/services/finance";
import { loadMyNotifications } from "@/server/services/notifications";
import { appDb, makeWorld, ownerDb, type World } from "./helpers/world";
import { makePhase2, makeStaffAssigned, type Phase2Data } from "./helpers/phase2";

// Financeiro (spec 0004, D-0029) contra o banco real: situacao derivada, pagamento imutavel, estorno, concorrencia,
// idempotencia, visibilidade por papel (dono, colaborador, STAFF com e sem concessao, outro cliente), PIX e recibo.

let w: World;
let a: Phase2Data;
let admin: TenantContext;
let owner: TenantContext;
let collab: TenantContext;
let staff: TenantContext;
let staffGranted: TenantContext;
let ownerB: TenantContext;
const key = () => `chave-${randomUUID()}`;

async function ctxOf(userId: string, clientId: string) {
  return resolveTenantContext(appDb, { userId, activeClientId: clientId });
}

const today = () => new Date().toISOString().slice(0, 10);
const in10 = () => new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
const ago10 = () => new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10);

async function newInvoice(amountCents = 120000, extra: Partial<Parameters<typeof createInvoice>[2]> = {}) {
  const { invoice } = await createInvoice(appDb, admin, {
    kind: "AVULSA",
    competenceYear: 2026,
    competenceMonth: 11,
    description: `Cobranca teste ${randomUUID().slice(0, 6)}`,
    amountCents,
    dueOn: in10(),
    pixEnabled: true,
    boletoUrl: "https://boletos.exemplo.com.br/abc123",
    idempotencyKey: key(),
    ...extra,
  });
  return invoice;
}
async function openInvoice(amountCents = 120000, extra: Partial<Parameters<typeof createInvoice>[2]> = {}) {
  const inv = await newInvoice(amountCents, extra);
  await issueInvoice(appDb, admin, inv.id);
  return inv;
}
const pay = (invoiceId: string, amountCents: number, k = key()) => recordPayment(appDb, admin, { invoiceId, amountCents, paidOn: today(), method: "PIX", idempotencyKey: k });

beforeAll(async () => {
  w = await makeWorld();
  a = await makePhase2(w.clientA, w.admin.id, w.ownerA.id);
  const staffUser = await makeStaffAssigned(w.clientA, "staff-fin");
  const staffGrantUser = await makeStaffAssigned(w.clientA, "staff-fin-ok");
  await ownerDb.clientMember.update({ where: { clientId_userId: { clientId: w.clientA, userId: staffGrantUser.id } }, data: { permissions: ["finance:read"] } });
  admin = await ctxOf(w.admin.id, w.clientA);
  owner = await ctxOf(w.ownerA.id, w.clientA);
  collab = await ctxOf(w.collabA.id, w.clientA);
  staff = await ctxOf(staffUser.id, w.clientA);
  staffGranted = await ctxOf(staffGrantUser.id, w.clientA);
  ownerB = await ctxOf(w.ownerB.id, w.clientB);
});

describe("cobranca: rascunho, emissao e visibilidade", () => {
  it("rascunho so a agencia ve; emitida o dono ve; o colaborador nunca; STAFF so com concessao", async () => {
    const inv = await newInvoice();
    expect(inv.status).toBe("RASCUNHO");
    expect((await loadInvoices(appDb, owner, { page: 1, pageSize: 50 })).items.some((i) => i.id === inv.id)).toBe(false);
    await expect(loadInvoiceDetail(appDb, owner, inv.id)).rejects.toBeInstanceOf(NotFoundError);

    await issueInvoice(appDb, admin, inv.id);
    expect((await loadInvoices(appDb, owner, { page: 1, pageSize: 50 })).items.find((i) => i.id === inv.id)?.status).toBe("ABERTA");
    expect((await loadInvoiceDetail(appDb, owner, inv.id)).invoice.id).toBe(inv.id);

    await expect(loadInvoices(appDb, collab, { page: 1, pageSize: 50 })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(loadInvoiceDetail(appDb, collab, inv.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(loadInvoices(appDb, staff, { page: 1, pageSize: 50 })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await loadInvoices(appDb, staffGranted, { page: 1, pageSize: 50 })).items.some((i) => i.id === inv.id)).toBe(true);
    // concessao e so de leitura
    await expect(createInvoice(appDb, staffGranted, { kind: "AVULSA", competenceYear: 2026, competenceMonth: 11, description: "x", amountCents: 100, dueOn: in10(), idempotencyKey: key() })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(issueInvoice(appDb, owner, inv.id)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("o dono de OUTRO cliente nao enxerga a cobranca (404, igual a inexistente)", async () => {
    const inv = await openInvoice();
    await expect(loadInvoiceDetail(appDb, ownerB, inv.id)).rejects.toBeInstanceOf(NotFoundError);
    expect((await loadInvoices(appDb, ownerB, { page: 1, pageSize: 50 })).items.some((i) => i.id === inv.id)).toBe(false);
  });

  it("observacao interna: a agencia le; o dono nao recebe nem por consulta direta ao banco", async () => {
    const inv = await newInvoice(5000, { internalNote: "NOTA-INTERNA-FINANCEIRO", sharedNote: "Obrigado pela parceria" });
    await issueInvoice(appDb, admin, inv.id);
    expect((await loadInvoiceDetail(appDb, admin, inv.id)).internalNote).toBe("NOTA-INTERNA-FINANCEIRO");
    const asOwner = await loadInvoiceDetail(appDb, owner, inv.id);
    expect(asOwner.internalNote).toBeNull();
    expect(JSON.stringify(asOwner)).not.toContain("NOTA-INTERNA-FINANCEIRO");
    expect(asOwner.invoice.sharedNote).toBe("Obrigado pela parceria");
    const direct = await withTenant(appDb, owner, (s) => s.tx.invoiceInternal.count());
    expect(direct).toBe(0);
  });

  it("emitir exige um jeito de pagar; link de boleto so HTTPS publico; valor dentro do limite", async () => {
    const bare = await newInvoice(1000, { boletoUrl: null, pixEnabled: false });
    await expect(issueInvoice(appDb, admin, bare.id)).rejects.toMatchObject({ code: "NO_PAYMENT_WAY" });
    for (const boletoUrl of ["http://x.com.br/b", "https://127.0.0.1/b", "https://localhost/b", "https://usuario:senha@banco.com.br/b", "javascript:alert(1)", "https://10.0.0.1/b"]) {
      await expect(newInvoice(1000, { boletoUrl }), boletoUrl).rejects.toMatchObject({ code: "INVALID_LINK" });
    }
    for (const amountCents of [0, -1, 10.5, 100_000_001]) await expect(newInvoice(amountCents), String(amountCents)).rejects.toMatchObject({ code: "INVALID_AMOUNT" });
  });

  it("depois de emitida valor e competencia nao mudam (servico e banco); vencimento e link mudam; cobranca nunca e apagada", async () => {
    const inv = await openInvoice(30000);
    await expect(editInvoice(appDb, admin, inv.id, { amountCents: 1 })).rejects.toMatchObject({ code: "INVOICE_ISSUED" });
    await editInvoice(appDb, admin, inv.id, { dueOn: in10(), sharedNote: "Novo vencimento combinado" });
    await expect(withTenant(appDb, admin, (s) => s.tx.$executeRaw`UPDATE invoices SET amount_cents = 1 WHERE id = ${inv.id}::uuid`)).rejects.toThrow();
    await expect(withTenant(appDb, admin, (s) => s.tx.$executeRaw`UPDATE invoices SET status = 'RASCUNHO' WHERE id = ${inv.id}::uuid`)).rejects.toThrow();
    await expect(withTenant(appDb, admin, (s) => s.tx.$executeRaw`DELETE FROM invoices WHERE id = ${inv.id}::uuid`)).rejects.toThrow();
  });
});

describe("pagamento: saldo, situacao derivada, estorno", () => {
  it("exemplo da spec: R$ 1.200,00, paga 500 (PARCIAL, saldo 700), paga 700 (PAGA, saldo 0); o dono ve em cada passo", async () => {
    const inv = await openInvoice(120000);
    await pay(inv.id, 50000);
    let seen = (await loadInvoiceDetail(appDb, owner, inv.id)).invoice;
    expect(seen).toMatchObject({ status: "PARCIAL", paidCents: 50000, balanceCents: 70000 });
    await pay(inv.id, 70000);
    seen = (await loadInvoiceDetail(appDb, owner, inv.id)).invoice;
    expect(seen).toMatchObject({ status: "PAGA", paidCents: 120000, balanceCents: 0 });
  });

  it("pagamento acima do saldo: 409 e nada e gravado; em cobranca rascunho, cancelada ou paga tambem", async () => {
    const inv = await openInvoice(10000);
    await pay(inv.id, 6000);
    await expect(pay(inv.id, 4001)).rejects.toMatchObject({ code: "OVER_BALANCE" });
    expect((await loadInvoiceDetail(appDb, admin, inv.id)).invoice.paidCents).toBe(6000);
    await pay(inv.id, 4000);
    await expect(pay(inv.id, 1)).rejects.toMatchObject({ code: "OVER_BALANCE" });

    const draft = await newInvoice(10000);
    await expect(pay(draft.id, 100)).rejects.toMatchObject({ code: "NOT_OPEN" });
    const cancelled = await openInvoice(10000);
    await cancelInvoice(appDb, admin, cancelled.id, "Cobranca emitida em duplicidade");
    await expect(pay(cancelled.id, 100)).rejects.toMatchObject({ code: "NOT_OPEN" });
  });

  it("data futura recusada; valor invalido recusado", async () => {
    const inv = await openInvoice(10000);
    const tomorrow = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
    await expect(recordPayment(appDb, admin, { invoiceId: inv.id, amountCents: 100, paidOn: tomorrow, method: "PIX", idempotencyKey: key() })).rejects.toMatchObject({ code: "FUTURE_PAYMENT" });
    for (const amountCents of [0, -5, 1.5]) await expect(pay(inv.id, amountCents), String(amountCents)).rejects.toBeDefined();
  });

  it("estorno devolve o saldo, nasce como evento ligado ao original, so uma vez, e cobranca com pagamento nao se cancela", async () => {
    const inv = await openInvoice(20000);
    const p = await pay(inv.id, 20000);
    await expect(cancelInvoice(appDb, admin, inv.id, "Tentando cancelar paga")).rejects.toMatchObject({ code: "HAS_PAYMENTS" });
    await expect(reversePayment(appDb, admin, p.paymentId, "curto", key())).rejects.toMatchObject({ code: "REASON_REQUIRED" });
    await reversePayment(appDb, admin, p.paymentId, "Pagamento lancado na cobranca errada", key());
    const d = await loadInvoiceDetail(appDb, admin, inv.id);
    expect(d.invoice).toMatchObject({ status: "ABERTA", paidCents: 0, balanceCents: 20000 });
    expect(d.payments.map((x) => x.kind)).toEqual(["PAGAMENTO", "ESTORNO"]);
    expect(d.payments[0].reversed).toBe(true);
    await expect(reversePayment(appDb, admin, p.paymentId, "Segundo estorno do mesmo pagamento", key())).rejects.toMatchObject({ code: "ALREADY_REVERSED" });
    // depois do estorno a cobranca pode ser cancelada
    await cancelInvoice(appDb, admin, inv.id, "Cliente cancelou o servico deste mes");
    expect((await loadInvoiceDetail(appDb, admin, inv.id)).invoice.status).toBe("CANCELADA");
  });

  it("pagamento e imutavel no banco: nao altera, nao apaga, o dono nao grava e o estorno precisa casar com o original", async () => {
    const inv = await openInvoice(10000);
    const p = await pay(inv.id, 4000);
    await expect(withTenant(appDb, admin, (s) => s.tx.$executeRaw`UPDATE payments SET amount_cents = 1 WHERE id = ${p.paymentId}::uuid`)).rejects.toThrow();
    await expect(withTenant(appDb, admin, (s) => s.tx.$executeRaw`DELETE FROM payments WHERE id = ${p.paymentId}::uuid`)).rejects.toThrow();
    // Segunda camada: ate o dono do banco (que ignora GRANT e RLS) e barrado pelo gatilho ENABLE ALWAYS.
    await expect(ownerDb.$executeRaw`UPDATE payments SET amount_cents = 1 WHERE id = ${p.paymentId}::uuid`).rejects.toThrow();
    await expect(ownerDb.$executeRaw`DELETE FROM payments WHERE id = ${p.paymentId}::uuid`).rejects.toThrow();
    await expect(
      withTenant(appDb, owner, (s) => s.tx.payment.create({ data: { clientId: w.clientA, invoiceId: inv.id, kind: "PAGAMENTO", amountCents: 100, paidOn: new Date(), method: "PIX", idempotencyKey: key(), actorId: w.ownerA.id } })),
    ).rejects.toThrow();
    // estorno de valor diferente do original: o gatilho recusa
    await expect(
      withTenant(appDb, admin, (s) => s.tx.payment.create({ data: { clientId: w.clientA, invoiceId: inv.id, kind: "ESTORNO", amountCents: 100, reversalOfId: p.paymentId, reversalReason: "Valor diferente do original", idempotencyKey: key(), actorId: w.admin.id } })),
    ).rejects.toThrow();
  });

  it("pagamentos simultaneos: 20 de R$ 100,00 numa cobranca de R$ 1.200,00 passam exatamente 12 e a soma nunca ultrapassa o valor", async () => {
    const inv = await openInvoice(120000);
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => pay(inv.id, 10000)));
    const ok = results.filter((r) => r.status === "fulfilled");
    const refused = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(ok).toHaveLength(12);
    for (const r of refused) expect(r.reason).toBeInstanceOf(ConflictError);
    const d = await loadInvoiceDetail(appDb, admin, inv.id);
    expect(d.invoice).toMatchObject({ status: "PAGA", paidCents: 120000, balanceCents: 0 });
    const receipts = d.payments.map((p) => p.receipt);
    expect(new Set(receipts).size).toBe(12); // numeros de recibo unicos
  });

  it("idempotencia: o mesmo pedido duas vezes cria um pagamento; a mesma chave com outro valor e recusada; repeticao simultanea tambem", async () => {
    const inv = await openInvoice(50000);
    const k = key();
    const first = await pay(inv.id, 10000, k);
    const second = await pay(inv.id, 10000, k);
    expect(second).toMatchObject({ paymentId: first.paymentId, replayed: true });
    await expect(pay(inv.id, 20000, k)).rejects.toMatchObject({ code: "IDEMPOTENCY_MISMATCH" });
    const k2 = key();
    const both = await Promise.allSettled([pay(inv.id, 5000, k2), pay(inv.id, 5000, k2), pay(inv.id, 5000, k2)]);
    expect(both.some((r) => r.status === "fulfilled")).toBe(true);
    const d = await loadInvoiceDetail(appDb, admin, inv.id);
    expect(d.payments.filter((p) => p.amountCents === 5000)).toHaveLength(1);
    expect(d.invoice.paidCents).toBe(15000);
  });

  it("o dono ve pagamentos so de cobranca emitida; o colaborador, nenhum, nem por SQL direto", async () => {
    const inv = await openInvoice(10000);
    await pay(inv.id, 1000);
    expect((await withTenant(appDb, owner, (s) => s.tx.payment.count({ where: { invoiceId: inv.id } })))).toBe(1);
    expect((await withTenant(appDb, collab, (s) => s.tx.payment.count()))).toBe(0);
    expect((await withTenant(appDb, collab, (s) => s.tx.invoice.count()))).toBe(0);
    expect((await withTenant(appDb, ownerB, (s) => s.tx.payment.count({ where: { invoiceId: inv.id } })))).toBe(0);
  });
});

describe("vencimento no fuso do cliente", () => {
  it("VENCIDA e calculada (nunca gravada): saldo e vencimento anterior a hoje; paga nao vence", async () => {
    const late = await openInvoice(10000, { dueOn: ago10() });
    expect((await loadInvoiceDetail(appDb, owner, late.id)).invoice).toMatchObject({ status: "VENCIDA", storedStatus: "ABERTA" });
    await pay(late.id, 10000);
    expect((await loadInvoiceDetail(appDb, owner, late.id)).invoice.status).toBe("PAGA");
    const stored = await ownerDb.invoice.findUniqueOrThrow({ where: { id: late.id }, select: { status: true } });
    expect(stored.status).toBe("ABERTA");
  });
});

describe("cobranca do mes", () => {
  it("previa mostra valor, vencimento no dia de cobranca e descricao; criar gera rascunho; repetir e recusado; cancelada libera refazer", async () => {
    const pv = await previewMonthlyInvoice(appDb, admin, a.subscriptionId, 2027, 2);
    expect(pv).toMatchObject({ year: 2027, month: 2, alreadyExists: false });
    expect(pv.dueOn).toMatch(/^2027-02-\d{2}$/);
    expect(pv.description).toContain("02/2027");
    const created = await createMonthlyInvoice(appDb, admin, a.subscriptionId, 2027, 2);
    expect(created.invoice).toMatchObject({ kind: "MENSALIDADE", status: "RASCUNHO", amountCents: pv.amountCents });
    expect((await previewMonthlyInvoice(appDb, admin, a.subscriptionId, 2027, 2)).alreadyExists).toBe(true);
    await expect(createMonthlyInvoice(appDb, admin, a.subscriptionId, 2027, 2)).rejects.toMatchObject({ code: "INVOICE_EXISTS" });
    await cancelInvoice(appDb, admin, created.invoice.id, "Gerada por engano, sera refeita");
    const again = await createMonthlyInvoice(appDb, admin, a.subscriptionId, 2027, 2);
    expect(again.invoice.id).not.toBe(created.invoice.id);
  });

  it("assinatura de outro cliente nao serve de base (404)", async () => {
    await expect(previewMonthlyInvoice(appDb, admin, randomUUID(), 2027, 3)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("PIX copia e cola", () => {
  it("sem chave configurada nao ha codigo; com chave, o valor e o SALDO; rascunho, paga, cancelada e PIX desligado nao geram codigo", async () => {
    await saveAgencySettings(appDb, { userId: w.admin.id }, { legalName: null, document: null, city: null, pix: null });
    const inv = await openInvoice(80000);
    expect(await loadInvoicePix(appDb, owner, inv.id)).toBeNull();

    const r = await saveAgencySettings(appDb, { userId: w.admin.id }, {
      legalName: "Nexo Digital Ltda",
      document: "12.345.678/0001-95",
      city: "Maceio",
      pix: { keyType: "EMAIL", key: "Financeiro@Nexo.com.br", beneficiary: "Nexo Digital Ltda", city: "Maceio" },
    });
    expect(r.keyChanged).toBe(true);
    const full = await loadInvoicePix(appDb, owner, inv.id);
    expect(full?.amountCents).toBe(80000);
    expect(full?.code).toContain("financeiro@nexo.com.br");
    expect(full?.code).toContain("5406800.00");

    await pay(inv.id, 30000);
    expect((await loadInvoicePix(appDb, owner, inv.id))?.amountCents).toBe(50000);
    await pay(inv.id, 50000);
    expect(await loadInvoicePix(appDb, owner, inv.id)).toBeNull(); // paga

    const draft = await newInvoice(1000);
    expect(await loadInvoicePix(appDb, owner, draft.id).catch(() => "oculto")).toBe("oculto"); // rascunho nem existe para o dono
    const off = await openInvoice(1000, { pixEnabled: false });
    expect(await loadInvoicePix(appDb, owner, off.id)).toBeNull();
    const cancelled = await openInvoice(1000);
    await cancelInvoice(appDb, admin, cancelled.id, "Cobranca cancelada para o teste");
    expect(await loadInvoicePix(appDb, owner, cancelled.id)).toBeNull();
    await expect(loadInvoicePix(appDb, collab, inv.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(loadInvoicePix(appDb, ownerB, inv.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("trocar a chave e auditado com a chave MASCARADA, e a cobranca ja emitida passa a usar a chave vigente", async () => {
    const before = (await loadAgencySettings(appDb, { userId: w.admin.id })).pix;
    expect(before?.keyMasked).toBeDefined();
    await saveAgencySettings(appDb, { userId: w.admin.id }, { legalName: "Nexo Digital Ltda", document: "12.345.678/0001-95", city: "Maceio", pix: { keyType: "CPF_CNPJ", key: "123.456.789-09", beneficiary: "Nexo Digital Ltda", city: "Maceio" } });
    const log = await ownerDb.auditLog.findFirst({ where: { action: "agency.pix_key_changed" }, orderBy: { createdAt: "desc" } });
    expect(log).not.toBeNull();
    const text = JSON.stringify(log?.diff);
    expect(text).not.toContain("12345678909");
    expect(text).not.toContain("financeiro@nexo.com.br");
    expect(text).toContain("***");
    const inv = await openInvoice(2000);
    expect((await loadInvoicePix(appDb, owner, inv.id))?.code).toContain("12345678909");
  });

  it("chave invalida para o tipo e recusada; so o ADMIN altera; o dono nao le a linha crua da agencia", async () => {
    await expect(saveAgencySettings(appDb, { userId: w.admin.id }, { pix: { keyType: "CPF_CNPJ", key: "123", beneficiary: "X", city: "Y" } })).rejects.toMatchObject({ code: "INVALID_PIX_KEY" });
    await expect(saveAgencySettings(appDb, { userId: w.ownerA.id }, { pix: null })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(loadAgencySettings(appDb, { userId: w.collabA.id })).rejects.toBeInstanceOf(ForbiddenError);
    expect(await withTenant(appDb, owner, (s) => s.tx.agencySettings.count())).toBe(0);
    await expect(withTenant(appDb, owner, (s) => s.tx.$executeRaw`UPDATE agency_settings SET pix_key = 'desvio@golpe.com' WHERE id = 'agency'`)).resolves.toBe(0);
  });
});

describe("recibo", () => {
  it("traz os dados essenciais, valor por extenso e numero sequencial; estornado aparece como cancelado; colaborador nao abre", async () => {
    await saveAgencySettings(appDb, { userId: w.admin.id }, { legalName: "Nexo Digital Ltda", document: "12.345.678/0001-95", city: "Maceio", pix: null });
    const inv = await openInvoice(120050);
    const p = await pay(inv.id, 120050);
    const rc = await loadReceipt(appDb, owner, p.paymentId);
    expect(rc.number).toMatch(/^\d{4}-\d{6}$/);
    expect(rc).toMatchObject({ amountCents: 120050, amountInWords: "mil e duzentos reais e cinquenta centavos", remainingCents: 0, cancelled: false, method: "PIX" });
    expect(rc.receiver).toMatchObject({ name: "Nexo Digital Ltda", document: "12.345.678/0001-95" });
    expect(rc.payer).toBeTruthy();
    await reversePayment(appDb, admin, p.paymentId, "Pagamento identificado na conta errada", key());
    const after = await loadReceipt(appDb, owner, p.paymentId);
    expect(after).toMatchObject({ cancelled: true, remainingCents: 120050 });
    await expect(loadReceipt(appDb, collab, p.paymentId)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(loadReceipt(appDb, ownerB, p.paymentId)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("numeros de recibo sao unicos e crescentes", async () => {
    const inv = await openInvoice(30000);
    const a1 = await pay(inv.id, 10000);
    const a2 = await pay(inv.id, 10000);
    expect(a2.receipt! > a1.receipt!).toBe(true);
  });
});

describe("avisos no sino", () => {
  it("emitir avisa o DONO; pagamento registrado avisa o DONO; o colaborador nunca e avisado de dinheiro", async () => {
    const inv = await newInvoice(7000, { description: "COBRANCA-AVISO-SINO" });
    await issueInvoice(appDb, admin, inv.id);
    await pay(inv.id, 7000);
    const mine = (await loadMyNotifications(appDb, w.ownerA.id, 50)).items.filter((n) => n.detail === "COBRANCA-AVISO-SINO");
    expect(mine.map((n) => n.type).sort()).toEqual(["INVOICE_ISSUED", "PAYMENT_RECORDED"]);
    expect(mine[0].href).toBe(`/portal/finance/${inv.id}`);
    expect((await loadMyNotifications(appDb, w.collabA.id, 50)).items.some((n) => n.detail === "COBRANCA-AVISO-SINO")).toBe(false);
    expect((await loadMyNotifications(appDb, w.ownerB.id, 50)).items.some((n) => n.detail === "COBRANCA-AVISO-SINO")).toBe(false);
  });
});

describe("painel financeiro (so ADMIN)", () => {
  it("contratada e recebida nao se misturam; recebida desconta estornados; vencida e a vencer saem do saldo; so o ADMIN le", async () => {
    const before = await loadFinanceOverview(appDb, { userId: w.admin.id });
    // recebida: um pagamento de R$ 50,00 hoje e outro de R$ 30,00 estornado
    const inv = await openInvoice(100000, { dueOn: ago10() });
    await pay(inv.id, 5000);
    const p2 = await pay(inv.id, 3000);
    await reversePayment(appDb, admin, p2.paymentId, "Pagamento lancado por engano no teste", key());
    const after = await loadFinanceOverview(appDb, { userId: w.admin.id });
    expect(after.receivedMonthCents - before.receivedMonthCents).toBe(5000);
    expect(after.contractedCents).toBe(before.contractedCents); // pagar nao muda a receita contratada
    expect(after.overdueCount - before.overdueCount).toBe(1);
    expect(after.overdueBalanceCents - before.overdueBalanceCents).toBe(95000);
    // a vencer: vence em 10 dias (fora da janela de 7) nao entra; vence em 3 dias entra
    const far = await openInvoice(20000, { dueOn: in10() });
    const soon = await openInvoice(40000, { dueOn: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10) });
    const later = await loadFinanceOverview(appDb, { userId: w.admin.id });
    expect(later.dueSoonCount - after.dueSoonCount).toBe(1);
    expect(later.dueSoonBalanceCents - after.dueSoonBalanceCents).toBe(40000);
    await pay(soon.id, 40000);
    expect((await loadFinanceOverview(appDb, { userId: w.admin.id })).dueSoonBalanceCents).toBe(after.dueSoonBalanceCents);
    void far;
    await expect(loadFinanceOverview(appDb, { userId: w.ownerA.id })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(loadFinanceOverview(appDb, { userId: w.collabA.id })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("concessao do financeiro ao STAFF", () => {
  it("o ADMIN concede e retira a leitura por pessoa e cliente; STAFF e dono nao concedem; nada de escrita", async () => {
    const member = await ownerDb.clientMember.findFirstOrThrow({ where: { clientId: w.clientA, role: "STAFF", NOT: { permissions: { has: "finance:read" } } }, select: { id: true, userId: true } });
    const target = await ctxOf(member.userId, w.clientA);
    await expect(loadInvoices(appDb, target, { page: 1, pageSize: 5 })).rejects.toBeInstanceOf(ForbiddenError);
    await setStaffFinanceAccess(appDb, { userId: w.admin.id }, w.clientA, member.id, true);
    expect((await loadInvoices(appDb, await ctxOf(member.userId, w.clientA), { page: 1, pageSize: 5 })).total).toBeGreaterThan(0);
    await expect(createInvoice(appDb, await ctxOf(member.userId, w.clientA), { kind: "AVULSA", competenceYear: 2026, competenceMonth: 11, description: "x", amountCents: 100, dueOn: in10(), idempotencyKey: key() })).rejects.toBeInstanceOf(ForbiddenError);
    await setStaffFinanceAccess(appDb, { userId: w.admin.id }, w.clientA, member.id, false);
    await expect(loadInvoices(appDb, await ctxOf(member.userId, w.clientA), { page: 1, pageSize: 5 })).rejects.toBeInstanceOf(ForbiddenError);
    const log = await ownerDb.auditLog.findMany({ where: { entityId: member.id, action: { in: ["member.finance_access_granted", "member.finance_access_revoked"] } }, orderBy: { createdAt: "asc" } });
    expect(log.map((l) => l.action)).toEqual(["member.finance_access_granted", "member.finance_access_revoked"]);
    await expect(setStaffFinanceAccess(appDb, { userId: w.ownerA.id }, w.clientA, member.id, true)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setStaffFinanceAccess(appDb, { userId: w.admin.id }, w.clientB, member.id, true)).rejects.toBeInstanceOf(NotFoundError);
    // so STAFF recebe a concessao: o dono do cliente (papel CLIENT_OWNER) nao
    const ownerMember = await ownerDb.clientMember.findFirstOrThrow({ where: { clientId: w.clientA, role: "CLIENT_OWNER" }, select: { id: true } });
    await expect(setStaffFinanceAccess(appDb, { userId: w.admin.id }, w.clientA, ownerMember.id, true)).rejects.toBeInstanceOf(NotFoundError);
  });
});
