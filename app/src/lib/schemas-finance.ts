import { z } from "zod";
import { isoDay } from "@/lib/schemas-fase2";

// Entrada do financeiro (fase 3, D-0029). TODO corpo e `strictObject`: campo desconhecido (clientId, status, actorId,
// paidCents...) vira 422 em vez de ser ignorado. Dinheiro SEMPRE em centavos inteiros (a tela converte "1.200,50").
// Cliente, autor e horario nunca vem do corpo.

const money = z.number({ error: "Informe o valor." }).int("O valor precisa ser em centavos inteiros.").min(1, "O valor precisa ser maior que zero.").max(100_000_000, "Valor acima do limite de R$ 1.000.000,00.");
const link = z.string().trim().max(2048, "O link e longo demais.");
const note = (max: number) => z.string().trim().max(max, `Texto muito longo (maximo ${max} caracteres).`);
const idemKey = z.string().trim().min(8, "Chave de repeticao invalida.").max(80, "Chave de repeticao invalida.");
const month = z.number().int().min(1).max(12);
const year = z.number().int().min(2020).max(2100);

export const invoiceBody = z.strictObject({
  kind: z.enum(["MENSALIDADE", "AVULSA"]),
  subscriptionId: z.string().uuid("Identificador invalido.").nullable().optional(),
  competenceYear: year,
  competenceMonth: month,
  description: z.string().trim().min(1, "Informe a descricao.").max(200, "Descricao longa demais (maximo 200)."),
  amountCents: money,
  dueOn: isoDay,
  boletoUrl: link.nullable().optional(),
  pixEnabled: z.boolean().optional(),
  sharedNote: note(1000).nullable().optional(),
  internalNote: note(2000).nullable().optional(),
  idempotencyKey: idemKey,
});

export const invoiceEditBody = z.strictObject({
  description: z.string().trim().min(1).max(200).optional(),
  amountCents: money.optional(),
  dueOn: isoDay.optional(),
  competenceYear: year.optional(),
  competenceMonth: month.optional(),
  boletoUrl: link.nullable().optional(),
  pixEnabled: z.boolean().optional(),
  sharedNote: note(1000).nullable().optional(),
  internalNote: note(2000).nullable().optional(),
});

export const invoiceCancelBody = z.strictObject({ reason: z.string().trim().min(10, "Explique o motivo (minimo 10 caracteres).").max(1000) });

export const PAYMENT_METHODS = ["PIX", "BOLETO", "TRANSFERENCIA", "DINHEIRO", "CARTAO", "OUTRO"] as const;
export const paymentBody = z.strictObject({
  amountCents: money,
  paidOn: isoDay,
  method: z.enum(PAYMENT_METHODS, { error: "Escolha a forma de pagamento." }),
  reference: note(200).nullable().optional(),
  evidenceUrl: link.nullable().optional(),
  idempotencyKey: idemKey,
});

export const reverseBody = z.strictObject({ reason: z.string().trim().min(10, "Explique o motivo (minimo 10 caracteres).").max(1000), idempotencyKey: idemKey });

export const monthlyQuery = z.object({ subscriptionId: z.string().uuid(), year: z.coerce.number().int().min(2020).max(2100), month: z.coerce.number().int().min(1).max(12) });
export const monthlyBody = z.strictObject({ subscriptionId: z.string().uuid(), year, month });

export const invoiceListQuery = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
  status: z.enum(["RASCUNHO", "ABERTA", "CANCELADA"]).optional(),
});

export const PIX_KEY_TYPES = ["CPF_CNPJ", "EMAIL", "TELEFONE", "ALEATORIA"] as const;
export const agencySettingsBody = z.strictObject({
  legalName: z.string().trim().max(120).nullable().optional(),
  document: z.string().trim().max(30).nullable().optional(),
  city: z.string().trim().max(60).nullable().optional(),
  pix: z
    .strictObject({
      keyType: z.enum(PIX_KEY_TYPES, { error: "Escolha o tipo da chave." }),
      key: z.string().trim().min(1, "Informe a chave PIX.").max(100),
      beneficiary: z.string().trim().min(1, "Informe o nome do beneficiario.").max(25, "Maximo de 25 caracteres (limite do PIX)."),
      city: z.string().trim().min(1, "Informe a cidade.").max(15, "Maximo de 15 caracteres (limite do PIX)."),
    })
    .nullable()
    .optional(),
});

// ---------- contratos e relatorios (P2 e P3) ----------

const longText = (max: number) => z.string().trim().max(max, `Texto muito longo (maximo ${max} caracteres).`);

export const contractBody = z.strictObject({
  title: z.string().trim().min(1, "Informe o titulo.").max(160),
  startsOn: isoDay.nullable().optional(),
  endsOn: isoDay.nullable().optional(),
  signingUrl: link.nullable().optional(),
  documentUrl: link.min(1, "Cole o link do documento."),
  note: longText(500).nullable().optional(),
});
export const contractPatchBody = z.strictObject({
  title: z.string().trim().min(1).max(160).optional(),
  startsOn: isoDay.nullable().optional(),
  endsOn: isoDay.nullable().optional(),
  signingUrl: link.nullable().optional(),
  status: z.enum(["ENVIADO", "ASSINADO", "ENCERRADO"]).optional(),
  visibility: z.enum(["INTERNO", "COMPARTILHADO"]).optional(),
  signedOn: isoDay.nullable().optional(),
  signedBy: z.string().trim().max(120).nullable().optional(),
  signedEvidenceUrl: link.nullable().optional(),
});
export const contractVersionBody = z.strictObject({ documentUrl: link.min(1, "Cole o link do documento."), note: longText(500).nullable().optional() });

const reportContent = {
  periodStart: isoDay,
  periodEnd: isoDay,
  summary: z.string().trim().min(1, "Escreva o resumo executivo.").max(4000),
  highlights: longText(4000).nullable().optional(),
  limitations: longText(4000).nullable().optional(),
  learnings: longText(4000).nullable().optional(),
  nextSteps: longText(4000).nullable().optional(),
  documentUrl: link.nullable().optional(),
};
export const reportBody = z.strictObject({ kind: z.enum(["AUDITORIA_INICIAL", "MENSAL", "OUTRO"]), title: z.string().trim().min(1, "Informe o titulo.").max(160), ...reportContent });
export const reportDraftBody = z.strictObject(reportContent);
