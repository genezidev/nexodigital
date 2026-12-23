import type { InvoiceKind, InvoiceStatus, PaymentKind, PaymentMethod } from "@/generated/prisma/enums";
import { assertCan } from "@/server/authorization/permissions";
import type { Scoped, Tx } from "@/server/db/scope";
import type { PaymentLine } from "@/server/domain/invoice-state";

// Toda consulta leva client_id = cliente da sessao, inclusive a busca por id. A RLS repete a regra: o dono do cliente so
// enxerga cobranca emitida; colaborador nada; STAFF so com a concessao finance:read.

export interface NewInvoiceRow {
  subscriptionId?: string | null;
  kind: InvoiceKind;
  competenceYear: number;
  competenceMonth: number;
  description: string;
  amountCents: number;
  dueOn: Date;
  boletoUrl?: string | null;
  pixEnabled: boolean;
  sharedNote?: string | null;
  idempotencyKey: string;
  createdById: string;
}

export async function insertInvoice(s: Scoped, row: NewInvoiceRow) {
  assertCan(s.ctx, "finance:manage");
  return s.tx.invoice.create({ data: { ...row, clientId: s.ctx.clientId, status: "RASCUNHO" } });
}

export async function getInvoice(s: Scoped, id: string) {
  assertCan(s.ctx, "finance:read");
  return s.tx.invoice.findFirst({ where: { id, clientId: s.ctx.clientId } });
}

export async function findInvoiceByKey(s: Scoped, idempotencyKey: string) {
  assertCan(s.ctx, "finance:read");
  return s.tx.invoice.findFirst({ where: { clientId: s.ctx.clientId, idempotencyKey } });
}

export async function pageInvoices(s: Scoped, q: { page: number; pageSize: number; status?: InvoiceStatus; q?: string; from?: string; to?: string }) {
  assertCan(s.ctx, "finance:read");
  const where = {
    clientId: s.ctx.clientId,
    ...(q.status ? { status: q.status } : {}),
    ...(q.q ? { description: { contains: q.q, mode: "insensitive" as const } } : {}),
    ...(q.from || q.to ? { dueOn: { ...(q.from ? { gte: new Date(`${q.from}T00:00:00Z`) } : {}), ...(q.to ? { lte: new Date(`${q.to}T00:00:00Z`) } : {}) } } : {}),
  };
  const [items, total] = await Promise.all([
    s.tx.invoice.findMany({ where, orderBy: [{ dueOn: "desc" }, { id: "asc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    s.tx.invoice.count({ where }),
  ]);
  return { items, total };
}

export async function updateInvoiceFields(
  s: Scoped,
  id: string,
  data: Partial<{ description: string; amountCents: number; dueOn: Date; competenceYear: number; competenceMonth: number; boletoUrl: string | null; pixEnabled: boolean; sharedNote: string | null; status: InvoiceStatus; issuedAt: Date; cancelledAt: Date; cancelReason: string }>,
) {
  assertCan(s.ctx, "finance:manage");
  const r = await s.tx.invoice.updateMany({ where: { id, clientId: s.ctx.clientId }, data: { ...data, updatedAt: new Date() } });
  return r.count;
}

export async function getInternalNote(s: Scoped, invoiceId: string) {
  assertCan(s.ctx, "finance:read");
  return s.tx.invoiceInternal.findFirst({ where: { invoiceId, clientId: s.ctx.clientId }, select: { note: true } });
}

export async function setInternalNote(s: Scoped, invoiceId: string, note: string | null, userId: string) {
  assertCan(s.ctx, "finance:manage");
  if (note === null) return;
  await s.tx.invoiceInternal.upsert({
    where: { invoiceId },
    create: { invoiceId, clientId: s.ctx.clientId, note, updatedById: userId },
    update: { note, updatedById: userId, updatedAt: new Date() },
  });
}

/** Linhas de pagamento (pagamentos e estornos) de varias cobrancas, para somar. */
export async function paymentLinesFor(tx: Tx, clientId: string, invoiceIds: string[]): Promise<Map<string, PaymentLine[]>> {
  const out = new Map<string, PaymentLine[]>();
  if (invoiceIds.length === 0) return out;
  const rows = await tx.payment.findMany({ where: { clientId, invoiceId: { in: invoiceIds } }, select: { invoiceId: true, kind: true, amountCents: true } });
  for (const r of rows) {
    const list = out.get(r.invoiceId) ?? [];
    list.push({ kind: r.kind, amountCents: r.amountCents });
    out.set(r.invoiceId, list);
  }
  return out;
}

export interface NewPaymentRow {
  invoiceId: string;
  kind: PaymentKind;
  amountCents: number;
  paidOn?: Date | null;
  method?: PaymentMethod | null;
  reference?: string | null;
  evidenceUrl?: string | null;
  reversalOfId?: string | null;
  reversalReason?: string | null;
  idempotencyKey: string;
  actorId: string;
}

export async function insertPayment(s: Scoped, row: NewPaymentRow) {
  assertCan(s.ctx, "finance:manage");
  return s.tx.payment.create({ data: { ...row, clientId: s.ctx.clientId } });
}

export async function findPaymentByKey(s: Scoped, idempotencyKey: string) {
  assertCan(s.ctx, "finance:read");
  return s.tx.payment.findFirst({ where: { clientId: s.ctx.clientId, idempotencyKey } });
}

export async function getPayment(s: Scoped, id: string) {
  assertCan(s.ctx, "finance:read");
  return s.tx.payment.findFirst({ where: { id, clientId: s.ctx.clientId } });
}

export async function listPaymentsOf(s: Scoped, invoiceId: string) {
  assertCan(s.ctx, "finance:read");
  return s.tx.payment.findMany({ where: { clientId: s.ctx.clientId, invoiceId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
}

export async function reversalOf(s: Scoped, paymentId: string) {
  assertCan(s.ctx, "finance:read");
  return s.tx.payment.findFirst({ where: { clientId: s.ctx.clientId, reversalOfId: paymentId }, select: { id: true, createdAt: true } });
}

export interface AgencyInfo {
  legal_name: string | null;
  document: string | null;
  city: string | null;
  pix_key_type: string | null;
  pix_key: string | null;
  pix_beneficiary: string | null;
  pix_city: string | null;
}

/** Dados da agencia para PIX e recibo, pela funcao do banco (so existe com cliente na sessao ou escopo de sistema). */
export async function agencyPaymentInfo(tx: Tx): Promise<AgencyInfo> {
  const rows = await tx.$queryRaw<AgencyInfo[]>`SELECT * FROM agency_payment_info()`;
  return rows[0] ?? { legal_name: null, document: null, city: null, pix_key_type: null, pix_key: null, pix_beneficiary: null, pix_city: null };
}
