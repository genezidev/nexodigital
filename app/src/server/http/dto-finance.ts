import { z } from "zod";

// Saida do financeiro (fase 3). Zod na SAIDA: `parse` descarta toda chave nao declarada, entao um campo novo do banco
// (observacao interna, idempotency_key, ids de quem fez) nunca vaza por acidente (R-4, R-13). Dinheiro em centavos.

const invoiceStatus = z.enum(["RASCUNHO", "ABERTA", "PARCIAL", "PAGA", "VENCIDA", "CANCELADA"]);

export const invoiceOut = z.object({
  id: z.string(),
  kind: z.string(),
  competenceYear: z.number(),
  competenceMonth: z.number(),
  description: z.string(),
  amountCents: z.number(),
  dueOn: z.string(),
  status: invoiceStatus,
  storedStatus: z.string(),
  paidCents: z.number(),
  balanceCents: z.number(),
  boletoUrl: z.string().nullable(),
  pixEnabled: z.boolean(),
  sharedNote: z.string().nullable(),
  issuedAt: z.string().nullable(),
  cancelledAt: z.string().nullable(),
  createdAt: z.string(),
});

export const paymentOut = z.object({
  id: z.string(),
  kind: z.enum(["PAGAMENTO", "ESTORNO"]),
  amountCents: z.number(),
  paidOn: z.string().nullable(),
  method: z.string().nullable(),
  reference: z.string().nullable(),
  evidenceUrl: z.string().nullable(),
  reversalReason: z.string().nullable(),
  reversed: z.boolean(),
  receipt: z.string().nullable(),
  createdAt: z.string(),
});

/** Detalhe para a agencia: com a observacao interna. */
export const invoiceDetailAgencyOut = z.object({ invoice: invoiceOut, internalNote: z.string().nullable(), payments: z.array(paymentOut) });
/** Detalhe para o dono do cliente: SEM observacao interna (o campo nem existe no esquema). */
export const invoiceDetailPortalOut = z.object({ invoice: invoiceOut, payments: z.array(paymentOut) });

export const pixOut = z.object({ code: z.string(), amountCents: z.number(), beneficiary: z.string(), txid: z.string() });

export const receiptOut = z.object({
  number: z.string().nullable(),
  issuedAt: z.string(),
  payer: z.string(),
  receiver: z.object({ name: z.string().nullable(), document: z.string().nullable(), city: z.string().nullable() }),
  amountCents: z.number(),
  amountInWords: z.string().nullable(),
  description: z.string(),
  competence: z.string(),
  paidOn: z.string().nullable(),
  method: z.string().nullable(),
  reference: z.string().nullable(),
  invoiceAmountCents: z.number(),
  remainingCents: z.number(),
  cancelled: z.boolean(),
});

export const monthlyPreviewOut = z.object({
  subscriptionId: z.string(),
  year: z.number(),
  month: z.number(),
  amountCents: z.number(),
  dueOn: z.string(),
  description: z.string(),
  alreadyExists: z.boolean(),
});

export const agencySettingsOut = z.object({
  legalName: z.string().nullable(),
  document: z.string().nullable(),
  city: z.string().nullable(),
  pix: z.object({ keyType: z.string().nullable(), keyMasked: z.string(), key: z.string(), beneficiary: z.string().nullable(), city: z.string().nullable() }).nullable(),
});
