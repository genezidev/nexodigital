// Regras puras do financeiro (spec 0004): valores em centavos INTEIROS, situacao derivada da soma dos pagamentos.
// O banco repete as regras que protegem o dinheiro (gatilhos payments_guard e invoices_guard); aqui ficam as contas
// que a tela e a API mostram. Nada aqui le o relogio: quem chama passa o "hoje" do fuso do cliente.

export type StoredInvoiceStatus = "RASCUNHO" | "ABERTA" | "CANCELADA";
export type DerivedInvoiceStatus = "RASCUNHO" | "ABERTA" | "PARCIAL" | "PAGA" | "VENCIDA" | "CANCELADA";

export const MAX_INVOICE_CENTS = 100_000_000; // R$ 1.000.000,00, igual ao CHECK do banco

export interface PaymentLine {
  kind: "PAGAMENTO" | "ESTORNO";
  amountCents: number;
}

/** Soma liquida: pagamentos menos estornos. Nunca negativa nem acima do valor numa base consistente; aqui so soma. */
export function netPaidCents(lines: readonly PaymentLine[]): number {
  return lines.reduce((sum, l) => sum + (l.kind === "PAGAMENTO" ? l.amountCents : -l.amountCents), 0);
}

export interface InvoiceView {
  status: DerivedInvoiceStatus;
  paidCents: number;
  balanceCents: number;
}

/**
 * Situacao mostrada: RASCUNHO e CANCELADA vem gravadas; ABERTA vira PAGA (saldo zero), PARCIAL (pagou parte) ou
 * VENCIDA (saldo maior que zero e vencimento anterior a HOJE no fuso do cliente). Vencimento no proprio dia nao vence.
 * `today` e `dueOn` sao datas ISO (AAAA-MM-DD): comparacao de texto e correta para esse formato.
 */
export function deriveInvoiceView(input: { status: StoredInvoiceStatus; amountCents: number; dueOn: string; paidCents: number; today: string }): InvoiceView {
  const paid = Math.max(input.paidCents, 0);
  const balance = Math.max(input.amountCents - paid, 0);
  if (input.status !== "ABERTA") return { status: input.status, paidCents: paid, balanceCents: input.status === "CANCELADA" ? 0 : input.amountCents - paid };
  if (balance === 0) return { status: "PAGA", paidCents: paid, balanceCents: 0 };
  if (input.dueOn < input.today) return { status: "VENCIDA", paidCents: paid, balanceCents: balance };
  return { status: paid > 0 ? "PARCIAL" : "ABERTA", paidCents: paid, balanceCents: balance };
}

export type PaymentCheck = { ok: true } | { ok: false; code: "INVALID_AMOUNT" | "OVER_BALANCE" | "NOT_OPEN" };

/** Conferencia amigavel antes de ir ao banco (o gatilho do banco continua sendo a barreira de verdade). */
export function checkNewPayment(input: { status: StoredInvoiceStatus; amountCents: number; paidCents: number; amountOfInvoiceCents: number }): PaymentCheck {
  if (!Number.isInteger(input.amountCents) || input.amountCents < 1 || input.amountCents > MAX_INVOICE_CENTS) return { ok: false, code: "INVALID_AMOUNT" };
  if (input.status !== "ABERTA") return { ok: false, code: "NOT_OPEN" };
  if (input.paidCents + input.amountCents > input.amountOfInvoiceCents) return { ok: false, code: "OVER_BALANCE" };
  return { ok: true };
}
