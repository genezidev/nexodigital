import { randomUUID } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import type { InvoiceStatus, PaymentMethod } from "@/generated/prisma/enums";
import { systemContextForAdmin, type TenantContext } from "@/server/authorization/context";
import { assertCan } from "@/server/authorization/permissions";
import type { Db } from "@/server/db/client";
import { withSystemScoped, withTenant, type Scoped } from "@/server/db/scope";
import { centsInWords } from "@/server/domain/amount-in-words";
import { validateHttpsLink } from "@/server/domain/external-link";
import { checkNewPayment, deriveInvoiceView, MAX_INVOICE_CENTS, netPaidCents, type InvoiceView } from "@/server/domain/invoice-state";
import { buildPixPayload, maskPixKey, normalizePixKey, pixTxid, type PixKeyType } from "@/server/domain/pix-brcode";
import { ConflictError, DomainRuleError, NotFoundError } from "@/server/errors";
import { recordAudit, recordSystemAudit } from "@/server/repositories/audit";
import { getClientById } from "@/server/repositories/clients";
import { getSubscription } from "@/server/repositories/subscriptions";
import {
  agencyPaymentInfo,
  findInvoiceByKey,
  findPaymentByKey,
  getInternalNote,
  getInvoice,
  getPayment,
  insertInvoice,
  insertPayment,
  listPaymentsOf,
  pageInvoices,
  paymentLinesFor,
  reversalOf,
  setInternalNote,
  updateInvoiceFields,
} from "@/server/repositories/finance";
import { notify } from "@/server/services/notifications";
import { todayIsoIn } from "@/lib/labels";

// Financeiro (spec 0004, D-0029). Dinheiro em centavos inteiros. O banco repete as regras que protegem o dinheiro
// (payments_guard, invoices_guard, RLS). Aqui: conferencias amigaveis, auditoria sem dado sensivel e avisos no sino.

const iso = (d: Date) => d.toISOString().slice(0, 10);

function safeBoletoUrl(raw: string | null | undefined): string | null {
  if (raw === undefined || raw === null || raw === "") return null;
  const link = validateHttpsLink(raw); // qualquer HTTPS publico (decisao 4): sem IP, sem usuario, sem porta, sem rede interna
  if (!link.ok) throw new DomainRuleError("INVALID_LINK", `Link recusado (${link.reason}).`);
  return link.href;
}

function checkAmount(amountCents: number) {
  if (!Number.isInteger(amountCents) || amountCents < 1 || amountCents > MAX_INVOICE_CENTS) {
    throw new DomainRuleError("INVALID_AMOUNT", "O valor precisa ser maior que zero e no maximo R$ 1.000.000,00.");
  }
}

async function clientTimezone(s: Scoped): Promise<string> {
  const c = await getClientById(s, s.ctx.clientId);
  return c?.timezone ?? "America/Maceio";
}

export interface InvoiceDto {
  id: string;
  kind: string;
  competenceYear: number;
  competenceMonth: number;
  description: string;
  amountCents: number;
  dueOn: string;
  status: InvoiceView["status"];
  storedStatus: InvoiceStatus;
  paidCents: number;
  balanceCents: number;
  boletoUrl: string | null;
  pixEnabled: boolean;
  sharedNote: string | null;
  issuedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
}

type InvoiceRow = NonNullable<Awaited<ReturnType<typeof getInvoice>>>;

function toDto(inv: InvoiceRow, paidCents: number, today: string): InvoiceDto {
  const v = deriveInvoiceView({ status: inv.status, amountCents: inv.amountCents, dueOn: iso(inv.dueOn), paidCents, today });
  return {
    id: inv.id,
    kind: inv.kind,
    competenceYear: inv.competenceYear,
    competenceMonth: inv.competenceMonth,
    description: inv.description,
    amountCents: inv.amountCents,
    dueOn: iso(inv.dueOn),
    status: v.status,
    storedStatus: inv.status,
    paidCents: v.paidCents,
    balanceCents: v.balanceCents,
    boletoUrl: inv.boletoUrl,
    pixEnabled: inv.pixEnabled,
    sharedNote: inv.sharedNote,
    issuedAt: inv.issuedAt ? inv.issuedAt.toISOString() : null,
    cancelledAt: inv.cancelledAt ? inv.cancelledAt.toISOString() : null,
    createdAt: inv.createdAt.toISOString(),
  };
}

// ---------- Cobranca: criar, editar, emitir, cancelar ----------

export interface NewInvoiceInput {
  subscriptionId?: string | null;
  kind: "MENSALIDADE" | "AVULSA";
  competenceYear: number;
  competenceMonth: number;
  description: string;
  amountCents: number;
  dueOn: string;
  boletoUrl?: string | null;
  pixEnabled?: boolean;
  sharedNote?: string | null;
  internalNote?: string | null;
  idempotencyKey: string;
}

export async function createInvoice(db: Db, ctx: TenantContext, input: NewInvoiceInput): Promise<{ invoice: InvoiceDto; replayed: boolean }> {
  assertCan(ctx, "finance:manage");
  checkAmount(input.amountCents);
  const boletoUrl = safeBoletoUrl(input.boletoUrl);
  try {
    return await withTenant(db, ctx, async (s) => {
      const existing = await findInvoiceByKey(s, input.idempotencyKey);
      const tz = await clientTimezone(s);
      const today = todayIsoIn(tz, new Date());
      if (existing) return { invoice: toDto(existing, 0, today), replayed: true };
      if (input.kind === "MENSALIDADE") {
        if (!input.subscriptionId) throw new DomainRuleError("SUBSCRIPTION_REQUIRED", "Mensalidade precisa de uma assinatura.");
        if (!(await getSubscription(s, input.subscriptionId))) throw new NotFoundError();
      } else if (input.subscriptionId) {
        if (!(await getSubscription(s, input.subscriptionId))) throw new NotFoundError();
      }
      const inv = await insertInvoice(s, {
        subscriptionId: input.subscriptionId ?? null,
        kind: input.kind,
        competenceYear: input.competenceYear,
        competenceMonth: input.competenceMonth,
        description: input.description.trim(),
        amountCents: input.amountCents,
        dueOn: new Date(`${input.dueOn}T00:00:00Z`),
        boletoUrl,
        pixEnabled: input.pixEnabled ?? true,
        sharedNote: input.sharedNote?.trim() || null,
        idempotencyKey: input.idempotencyKey,
        createdById: ctx.userId,
      });
      await setInternalNote(s, inv.id, input.internalNote?.trim() || null, ctx.userId);
      await recordAudit(s, { action: "invoice.created", entityType: "invoice", entityId: inv.id, diff: { kind: inv.kind, amountCents: inv.amountCents, dueOn: input.dueOn, competence: `${inv.competenceYear}-${inv.competenceMonth}`, boletoHost: boletoUrl ? new URL(boletoUrl).host : null } });
      return { invoice: toDto(inv, 0, today), replayed: false };
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ConflictError("INVOICE_EXISTS", input.kind === "MENSALIDADE" ? "Ja existe uma mensalidade desta assinatura nesta competencia." : "Esta cobranca ja foi criada.");
    }
    throw error;
  }
}

export interface EditInvoiceInput {
  description?: string;
  amountCents?: number;
  dueOn?: string;
  competenceYear?: number;
  competenceMonth?: number;
  boletoUrl?: string | null;
  pixEnabled?: boolean;
  sharedNote?: string | null;
  internalNote?: string | null;
}

/** RASCUNHO muda tudo; ABERTA so vencimento, link, PIX e observacoes (valor e competencia o banco recusa depois de emitida). */
export async function editInvoice(db: Db, ctx: TenantContext, invoiceId: string, input: EditInvoiceInput) {
  assertCan(ctx, "finance:manage");
  if (input.amountCents !== undefined) checkAmount(input.amountCents);
  const boletoUrl = input.boletoUrl === undefined ? undefined : safeBoletoUrl(input.boletoUrl);
  return withTenant(db, ctx, async (s) => {
    const inv = await getInvoice(s, invoiceId);
    if (!inv) throw new NotFoundError();
    if (inv.status === "CANCELADA") throw new DomainRuleError("INVOICE_CANCELLED", "Cobranca cancelada nao muda.");
    if (inv.status === "ABERTA" && (input.amountCents !== undefined || input.competenceYear !== undefined || input.competenceMonth !== undefined || input.description !== undefined)) {
      throw new DomainRuleError("INVOICE_ISSUED", "Depois de emitida, valor, competencia e descricao nao mudam: cancele e crie outra.");
    }
    const changed = await updateInvoiceFields(s, invoiceId, {
      ...(input.description !== undefined ? { description: input.description.trim() } : {}),
      ...(input.amountCents !== undefined ? { amountCents: input.amountCents } : {}),
      ...(input.dueOn !== undefined ? { dueOn: new Date(`${input.dueOn}T00:00:00Z`) } : {}),
      ...(input.competenceYear !== undefined ? { competenceYear: input.competenceYear } : {}),
      ...(input.competenceMonth !== undefined ? { competenceMonth: input.competenceMonth } : {}),
      ...(boletoUrl !== undefined ? { boletoUrl } : {}),
      ...(input.pixEnabled !== undefined ? { pixEnabled: input.pixEnabled } : {}),
      ...(input.sharedNote !== undefined ? { sharedNote: input.sharedNote?.trim() || null } : {}),
    });
    if (changed !== 1) throw new NotFoundError();
    if (input.internalNote !== undefined) await setInternalNote(s, invoiceId, input.internalNote?.trim() || null, ctx.userId);
    await recordAudit(s, { action: "invoice.updated", entityType: "invoice", entityId: invoiceId, diff: { fields: Object.keys(input).filter((k) => k !== "internalNote" && k !== "boletoUrl"), boletoChanged: input.boletoUrl !== undefined, internalNoteChanged: input.internalNote !== undefined } });
    return { id: invoiceId };
  });
}

/** Emite: RASCUNHO vira ABERTA e o dono do cliente e avisado no sino. */
export async function issueInvoice(db: Db, ctx: TenantContext, invoiceId: string, now: Date = new Date()) {
  assertCan(ctx, "finance:manage");
  return withTenant(db, ctx, async (s) => {
    const inv = await getInvoice(s, invoiceId);
    if (!inv) throw new NotFoundError();
    if (inv.status !== "RASCUNHO") throw new ConflictError("NOT_DRAFT", "Esta cobranca ja foi emitida ou cancelada.");
    if (!inv.boletoUrl && !inv.pixEnabled) throw new DomainRuleError("NO_PAYMENT_WAY", "Informe o link do boleto ou habilite o PIX antes de emitir.");
    if ((await updateInvoiceFields(s, invoiceId, { status: "ABERTA", issuedAt: now })) !== 1) throw new NotFoundError();
    await recordAudit(s, { action: "invoice.issued", entityType: "invoice", entityId: invoiceId, diff: { amountCents: inv.amountCents, dueOn: iso(inv.dueOn) } });
    await notify(s.tx, { clientId: ctx.clientId, audience: "CLIENT_OWNERS", type: "INVOICE_ISSUED", excludeUserId: ctx.userId, target: { kind: "invoice", id: invoiceId }, detail: inv.description });
    return { id: invoiceId, status: "ABERTA" as const };
  });
}

export async function cancelInvoice(db: Db, ctx: TenantContext, invoiceId: string, reason: string, now: Date = new Date()) {
  assertCan(ctx, "finance:manage");
  const why = reason.trim();
  if (why.length < 10) throw new DomainRuleError("REASON_REQUIRED", "O cancelamento exige um motivo de pelo menos 10 caracteres.");
  return withTenant(db, ctx, async (s) => {
    const inv = await getInvoice(s, invoiceId);
    if (!inv) throw new NotFoundError();
    if (inv.status === "CANCELADA") throw new ConflictError("ALREADY_CANCELLED", "Esta cobranca ja esta cancelada.");
    const lines = (await paymentLinesFor(s.tx, ctx.clientId, [invoiceId])).get(invoiceId) ?? [];
    if (netPaidCents(lines) !== 0) throw new ConflictError("HAS_PAYMENTS", "Cobranca com pagamento nao se cancela: estorne o pagamento antes.");
    if ((await updateInvoiceFields(s, invoiceId, { status: "CANCELADA", cancelledAt: now, cancelReason: why })) !== 1) throw new NotFoundError();
    await recordAudit(s, { action: "invoice.cancelled", entityType: "invoice", entityId: invoiceId, diff: { from: inv.status, reasonLength: why.length } });
    return { id: invoiceId, status: "CANCELADA" as const };
  });
}

// ---------- Pagamentos: registrar e estornar (sem editar, sem apagar) ----------

export interface NewPaymentInput {
  invoiceId: string;
  amountCents: number;
  paidOn: string;
  method: PaymentMethod;
  reference?: string | null;
  evidenceUrl?: string | null;
  idempotencyKey: string;
}

export async function recordPayment(db: Db, ctx: TenantContext, input: NewPaymentInput, now: Date = new Date()) {
  assertCan(ctx, "finance:manage");
  const evidenceUrl = safeBoletoUrl(input.evidenceUrl);
  try {
    return await withTenant(db, ctx, async (s) => {
      const same = await findPaymentByKey(s, input.idempotencyKey);
      if (same) {
        if (same.invoiceId !== input.invoiceId || same.amountCents !== input.amountCents) throw new ConflictError("IDEMPOTENCY_MISMATCH", "Esta chave ja foi usada em outro pagamento.");
        return { paymentId: same.id, replayed: true, receipt: receiptNumber(same.receiptYear, same.receiptSeq) };
      }
      const inv = await getInvoice(s, input.invoiceId);
      if (!inv) throw new NotFoundError();
      const tz = await clientTimezone(s);
      if (input.paidOn > todayIsoIn(tz, now)) throw new DomainRuleError("FUTURE_PAYMENT", "A data do pagamento nao pode ser futura.");
      const lines = (await paymentLinesFor(s.tx, ctx.clientId, [inv.id])).get(inv.id) ?? [];
      const check = checkNewPayment({ status: inv.status, amountCents: input.amountCents, paidCents: netPaidCents(lines), amountOfInvoiceCents: inv.amountCents });
      if (!check.ok) {
        if (check.code === "OVER_BALANCE") throw new ConflictError("OVER_BALANCE", "O valor e maior que o saldo da cobranca.");
        if (check.code === "NOT_OPEN") throw new ConflictError("NOT_OPEN", "So cobranca emitida e nao cancelada recebe pagamento.");
        throw new DomainRuleError("INVALID_AMOUNT", "Valor invalido.");
      }
      const p = await insertPayment(s, {
        invoiceId: inv.id,
        kind: "PAGAMENTO",
        amountCents: input.amountCents,
        paidOn: new Date(`${input.paidOn}T00:00:00Z`),
        method: input.method,
        reference: input.reference?.trim() || null,
        evidenceUrl,
        idempotencyKey: input.idempotencyKey,
        actorId: ctx.userId,
      });
      await recordAudit(s, { action: "payment.recorded", entityType: "payment", entityId: p.id, diff: { invoiceId: inv.id, amountCents: p.amountCents, method: input.method, paidOn: input.paidOn, receipt: receiptNumber(p.receiptYear, p.receiptSeq) } });
      await notify(s.tx, { clientId: ctx.clientId, audience: "CLIENT_OWNERS", type: "PAYMENT_RECORDED", excludeUserId: ctx.userId, target: { kind: "invoice", id: inv.id }, detail: inv.description });
      return { paymentId: p.id, replayed: false, receipt: receiptNumber(p.receiptYear, p.receiptSeq) };
    });
  } catch (error) {
    throw mapMoneyError(error);
  }
}

export async function reversePayment(db: Db, ctx: TenantContext, paymentId: string, reason: string, idempotencyKey: string) {
  assertCan(ctx, "finance:manage");
  const why = reason.trim();
  if (why.length < 10) throw new DomainRuleError("REASON_REQUIRED", "O estorno exige um motivo de pelo menos 10 caracteres.");
  try {
    return await withTenant(db, ctx, async (s) => {
      const same = await findPaymentByKey(s, idempotencyKey);
      if (same) return { reversalId: same.id, replayed: true };
      const orig = await getPayment(s, paymentId);
      if (!orig || orig.kind !== "PAGAMENTO") throw new NotFoundError();
      if (await reversalOf(s, orig.id)) throw new ConflictError("ALREADY_REVERSED", "Este pagamento ja foi estornado.");
      const r = await insertPayment(s, { invoiceId: orig.invoiceId, kind: "ESTORNO", amountCents: orig.amountCents, reversalOfId: orig.id, reversalReason: why, idempotencyKey, actorId: ctx.userId });
      await recordAudit(s, { action: "payment.reversed", entityType: "payment", entityId: r.id, diff: { reversalOf: orig.id, invoiceId: orig.invoiceId, amountCents: orig.amountCents, reasonLength: why.length } });
      return { reversalId: r.id, replayed: false };
    });
  } catch (error) {
    throw mapMoneyError(error);
  }
}

/** Erros do banco (gatilho, CHECK, unicidade) viram erros de dominio com mensagem clara; o resto segue como esta. */
function mapMoneyError(error: unknown): unknown {
  const text = error instanceof Error ? error.message : "";
  if (/acima do saldo/i.test(text)) return new ConflictError("OVER_BALANCE", "O valor e maior que o saldo da cobranca.");
  if (/so cobranca ABERTA/i.test(text)) return new ConflictError("NOT_OPEN", "So cobranca emitida e nao cancelada recebe pagamento.");
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    const target = JSON.stringify(error.meta?.target ?? "");
    if (/reversal_of/i.test(target)) return new ConflictError("ALREADY_REVERSED", "Este pagamento ja foi estornado.");
    return new ConflictError("IDEMPOTENCY_CONFLICT", "Pedido repetido ao mesmo tempo; tente de novo.");
  }
  return error;
}

function receiptNumber(year: number | null, seq: number | null): string | null {
  return year !== null && seq !== null ? `${year}-${String(seq).padStart(6, "0")}` : null;
}

// ---------- Leitura (agencia e dono) ----------

export async function loadInvoices(db: Db, ctx: TenantContext, q: { page: number; pageSize: number; status?: InvoiceStatus; q?: string; from?: string; to?: string }) {
  assertCan(ctx, "finance:read");
  return withTenant(db, ctx, async (s) => {
    const { items, total } = await pageInvoices(s, q);
    const lines = await paymentLinesFor(s.tx, ctx.clientId, items.map((i) => i.id));
    const today = todayIsoIn(await clientTimezone(s), new Date());
    return { items: items.map((i) => toDto(i, netPaidCents(lines.get(i.id) ?? []), today)), total };
  });
}

export async function loadInvoiceDetail(db: Db, ctx: TenantContext, invoiceId: string) {
  assertCan(ctx, "finance:read");
  return withTenant(db, ctx, async (s) => {
    const inv = await getInvoice(s, invoiceId);
    if (!inv) throw new NotFoundError();
    const payments = await listPaymentsOf(s, invoiceId);
    const today = todayIsoIn(await clientTimezone(s), new Date());
    const dto = toDto(inv, netPaidCents(payments.map((p) => ({ kind: p.kind, amountCents: p.amountCents }))), today);
    // Observacao interna: so a agencia (a RLS ja esconde do cliente; aqui e a segunda camada).
    const internal = ctx.globalRole === "USER" ? null : ((await getInternalNote(s, invoiceId))?.note ?? null);
    const reversed = new Set(payments.filter((p) => p.reversalOfId).map((p) => p.reversalOfId as string));
    return {
      invoice: dto,
      internalNote: internal,
      payments: payments.map((p) => ({
        id: p.id,
        kind: p.kind,
        amountCents: p.amountCents,
        paidOn: p.paidOn ? iso(p.paidOn) : null,
        method: p.method,
        reference: p.reference,
        evidenceUrl: p.evidenceUrl,
        reversalReason: p.reversalReason,
        reversed: reversed.has(p.id),
        receipt: receiptNumber(p.receiptYear, p.receiptSeq),
        createdAt: p.createdAt.toISOString(),
      })),
    };
  });
}

// ---------- Cobranca do mes: previa e confirmacao ----------

export async function previewMonthlyInvoice(db: Db, ctx: TenantContext, subscriptionId: string, year: number, month: number) {
  assertCan(ctx, "finance:manage");
  return withTenant(db, ctx, async (s) => {
    const sub = await getSubscription(s, subscriptionId);
    if (!sub || sub.status !== "ATIVA") throw new NotFoundError();
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const day = Math.min(sub.billingDay, lastDay);
    const dueOn = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const exists = (await s.tx.invoice.count({ where: { clientId: ctx.clientId, subscriptionId, kind: "MENSALIDADE", competenceYear: year, competenceMonth: month, status: { not: "CANCELADA" } } })) > 0;
    return {
      subscriptionId,
      year,
      month,
      amountCents: sub.amountCents,
      dueOn,
      description: `Mensalidade ${String(month).padStart(2, "0")}/${year} - ${sub.planName}`,
      alreadyExists: exists,
    };
  });
}

/** Cria a mensalidade (RASCUNHO) depois da previa confirmada. Uma por assinatura e competencia (o banco garante). */
export async function createMonthlyInvoice(db: Db, ctx: TenantContext, subscriptionId: string, year: number, month: number) {
  const preview = await previewMonthlyInvoice(db, ctx, subscriptionId, year, month);
  if (preview.alreadyExists) throw new ConflictError("INVOICE_EXISTS", "Ja existe uma mensalidade desta assinatura nesta competencia.");
  return createInvoice(db, ctx, {
    subscriptionId,
    kind: "MENSALIDADE",
    competenceYear: year,
    competenceMonth: month,
    description: preview.description,
    amountCents: preview.amountCents,
    dueOn: preview.dueOn,
    pixEnabled: true,
    // Chave unica por criacao: a duplicidade (toque duplo no botao, duas abas) e barrada pelo indice unico da mensalidade nao cancelada,
    // e uma mensalidade cancelada libera o mes para ser refeita.
    idempotencyKey: `mensalidade-${randomUUID()}`,
  });
}

// ---------- PIX da cobranca (copia e cola) ----------

export async function loadInvoicePix(db: Db, ctx: TenantContext, invoiceId: string) {
  assertCan(ctx, "finance:read");
  return withTenant(db, ctx, async (s) => {
    const inv = await getInvoice(s, invoiceId);
    if (!inv) throw new NotFoundError();
    const lines = (await paymentLinesFor(s.tx, ctx.clientId, [inv.id])).get(inv.id) ?? [];
    const view = deriveInvoiceView({ status: inv.status, amountCents: inv.amountCents, dueOn: iso(inv.dueOn), paidCents: netPaidCents(lines), today: todayIsoIn(await clientTimezone(s), new Date()) });
    // Nunca gera codigo para rascunho, cancelada ou paga, nem sem PIX habilitado, nem sem chave configurada.
    if (inv.status !== "ABERTA" || !inv.pixEnabled || view.balanceCents < 1) return null;
    const agency = await agencyPaymentInfo(s.tx);
    if (!agency.pix_key || !agency.pix_beneficiary || !agency.pix_city) return null;
    const txid = pixTxid(inv.id);
    const code = buildPixPayload({ key: agency.pix_key, beneficiary: agency.pix_beneficiary, city: agency.pix_city, amountCents: view.balanceCents, txid });
    return { code, amountCents: view.balanceCents, beneficiary: agency.pix_beneficiary, txid };
  });
}

// ---------- Recibo ----------

export async function loadReceipt(db: Db, ctx: TenantContext, paymentId: string) {
  assertCan(ctx, "finance:read");
  return withTenant(db, ctx, async (s) => {
    const p = await getPayment(s, paymentId);
    if (!p || p.kind !== "PAGAMENTO") throw new NotFoundError();
    const inv = await getInvoice(s, p.invoiceId);
    const client = await getClientById(s, ctx.clientId);
    if (!inv || !client) throw new NotFoundError();
    const lines = (await paymentLinesFor(s.tx, ctx.clientId, [inv.id])).get(inv.id) ?? [];
    const agency = await agencyPaymentInfo(s.tx);
    const rev = await reversalOf(s, p.id);
    return {
      number: receiptNumber(p.receiptYear, p.receiptSeq),
      issuedAt: p.createdAt.toISOString(),
      payer: client.name,
      receiver: { name: agency.legal_name, document: agency.document, city: agency.city },
      amountCents: p.amountCents,
      amountInWords: centsInWords(p.amountCents),
      description: inv.description,
      competence: `${String(inv.competenceMonth).padStart(2, "0")}/${inv.competenceYear}`,
      paidOn: p.paidOn ? iso(p.paidOn) : null,
      method: p.method,
      reference: p.reference,
      invoiceAmountCents: inv.amountCents,
      remainingCents: Math.max(inv.amountCents - netPaidCents(lines), 0),
      cancelled: Boolean(rev),
    };
  });
}

// ---------- Dados da agencia (so ADMIN): recebedor, documento e PIX ----------

export interface AgencySettingsInput {
  legalName?: string | null;
  document?: string | null;
  city?: string | null;
  pix?: { keyType: PixKeyType; key: string; beneficiary: string; city: string } | null;
}

export async function loadAgencySettings(db: Db, actor: { userId: string }) {
  const sys = await systemContextForAdmin(db, actor.userId);
  return withSystemScoped(db, sys, async (s) => {
    const row = await s.tx.agencySettings.findUnique({ where: { id: "agency" } });
    return {
      legalName: row?.legalName ?? null,
      document: row?.document ?? null,
      city: row?.city ?? null,
      pix: row?.pixKey ? { keyType: row.pixKeyType, keyMasked: maskPixKey(row.pixKey), key: row.pixKey, beneficiary: row.pixBeneficiary, city: row.pixCity } : null,
    };
  });
}

/** Troca de chave PIX e a acao mais sensivel (desviaria pagamentos): so ADMIN, auditada com a chave MASCARADA antes e depois. */
export async function saveAgencySettings(db: Db, actor: { userId: string }, input: AgencySettingsInput) {
  const sys = await systemContextForAdmin(db, actor.userId);
  let pix: { keyType: PixKeyType; key: string } | null = null;
  if (input.pix) {
    const key = normalizePixKey(input.pix.keyType, input.pix.key);
    if (!key) throw new DomainRuleError("INVALID_PIX_KEY", "A chave PIX nao e valida para o tipo escolhido.");
    pix = { keyType: input.pix.keyType, key };
  }
  return withSystemScoped(db, sys, async (s) => {
    const before = await s.tx.agencySettings.findUnique({ where: { id: "agency" } });
    await s.tx.agencySettings.update({
      where: { id: "agency" },
      data: {
        legalName: input.legalName?.trim() || null,
        document: input.document?.trim() || null,
        city: input.city?.trim() || null,
        pixKeyType: pix?.keyType ?? null,
        pixKey: pix?.key ?? null,
        pixBeneficiary: input.pix ? input.pix.beneficiary.trim() : null,
        pixCity: input.pix ? input.pix.city.trim() : null,
        updatedById: actor.userId,
        updatedAt: new Date(),
      },
    });
    const keyChanged = (before?.pixKey ?? null) !== (pix?.key ?? null);
    await recordSystemAudit(s, {
      action: keyChanged ? "agency.pix_key_changed" : "agency.settings_updated",
      entityType: "agency_settings",
      entityId: "agency",
      diff: { pixKeyBefore: before?.pixKey ? maskPixKey(before.pixKey) : null, pixKeyAfter: pix ? maskPixKey(pix.key) : null, legalNameSet: Boolean(input.legalName), documentSet: Boolean(input.document) },
    });
    return { keyChanged };
  });
}

// ---------- Painel financeiro da agencia (so ADMIN) ----------

export interface FinanceOverview {
  /** Soma das mensalidades das assinaturas ATIVAS (contratada). NAO e dinheiro recebido. */
  contractedCents: number;
  /** Pagamentos com data no mes corrente, sem os estornados (recebida). */
  receivedMonthCents: number;
  overdueCount: number;
  overdueBalanceCents: number;
  dueSoonCount: number;
  dueSoonBalanceCents: number;
  monthLabel: string;
}

/**
 * Contratada e recebida NUNCA se misturam. Vencida e a vencer usam o "hoje" do fuso de cada cliente (o SQL converte por
 * cliente). Roda em escopo de sistema do ADMIN: as somas passam por todos os clientes, e a funcao devolve so numeros.
 */
export async function loadFinanceOverview(db: Db, actor: { userId: string }, now: Date = new Date()): Promise<FinanceOverview> {
  const sys = await systemContextForAdmin(db, actor.userId);
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return withSystemScoped(db, sys, async (s) => {
    const [c] = await s.tx.$queryRaw<{ total: bigint }[]>`SELECT COALESCE(SUM(amount_cents), 0)::bigint AS total FROM subscriptions WHERE status = 'ATIVA'`;
    const [r] = await s.tx.$queryRaw<{ total: bigint }[]>`
      SELECT COALESCE(SUM(p.amount_cents), 0)::bigint AS total FROM payments p
       WHERE p.kind = 'PAGAMENTO' AND p.paid_on >= ${start}::date AND p.paid_on < ${end}::date
         AND NOT EXISTS (SELECT 1 FROM payments x WHERE x.reversal_of_id = p.id)`;
    const [o] = await s.tx.$queryRaw<{ overdue_n: bigint; overdue_sum: bigint; soon_n: bigint; soon_sum: bigint }[]>`
      SELECT
        COUNT(*) FILTER (WHERE t.balance > 0 AND t.due_on < t.today)::bigint AS overdue_n,
        COALESCE(SUM(t.balance) FILTER (WHERE t.balance > 0 AND t.due_on < t.today), 0)::bigint AS overdue_sum,
        COUNT(*) FILTER (WHERE t.balance > 0 AND t.due_on >= t.today AND t.due_on <= t.today + 7)::bigint AS soon_n,
        COALESCE(SUM(t.balance) FILTER (WHERE t.balance > 0 AND t.due_on >= t.today AND t.due_on <= t.today + 7), 0)::bigint AS soon_sum
      FROM (
        SELECT i.due_on, (i.amount_cents - COALESCE(n.net, 0)) AS balance, (now() AT TIME ZONE c.timezone)::date AS today
          FROM invoices i
          JOIN clients c ON c.id = i.client_id
          LEFT JOIN LATERAL (SELECT SUM(CASE WHEN p.kind = 'PAGAMENTO' THEN p.amount_cents ELSE -p.amount_cents END) AS net FROM payments p WHERE p.invoice_id = i.id) n ON true
         WHERE i.status = 'ABERTA'
      ) t`;
    return {
      contractedCents: Number(c.total),
      receivedMonthCents: Number(r.total),
      overdueCount: Number(o.overdue_n),
      overdueBalanceCents: Number(o.overdue_sum),
      dueSoonCount: Number(o.soon_n),
      dueSoonBalanceCents: Number(o.soon_sum),
      monthLabel: `${String(now.getUTCMonth() + 1).padStart(2, "0")}/${now.getUTCFullYear()}`,
    };
  });
}

/** Concede ou tira do STAFF (por pessoa e cliente) a leitura do financeiro. So ADMIN; nunca da escrita. */
export async function setStaffFinanceAccess(db: Db, actor: { userId: string }, clientId: string, memberId: string, allowed: boolean) {
  const sys = await systemContextForAdmin(db, actor.userId);
  return withSystemScoped(db, sys, async (s) => {
    const m = await s.tx.clientMember.findFirst({ where: { id: memberId, clientId, role: "STAFF" }, select: { id: true, permissions: true } });
    if (!m) throw new NotFoundError();
    const has = m.permissions.includes("finance:read");
    if (has === allowed) return { allowed };
    const next = allowed ? [...m.permissions, "finance:read"] : m.permissions.filter((p) => p !== "finance:read");
    await s.tx.clientMember.update({ where: { id: memberId }, data: { permissions: next } });
    await recordSystemAudit(s, { action: allowed ? "member.finance_access_granted" : "member.finance_access_revoked", entityType: "client_member", entityId: memberId, clientId, diff: { clientId } });
    return { allowed };
  });
}
