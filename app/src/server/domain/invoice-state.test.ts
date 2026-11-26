import { describe, expect, it } from "vitest";
import { checkNewPayment, deriveInvoiceView, netPaidCents } from "./invoice-state";

const base = { status: "ABERTA" as const, amountCents: 120000, dueOn: "2026-12-10", today: "2026-12-01" };

describe("situacao derivada da cobranca", () => {
  it("exemplo da spec: 120000, paga 50000 = PARCIAL com saldo 70000; paga mais 70000 = PAGA com saldo 0", () => {
    expect(deriveInvoiceView({ ...base, paidCents: 0 })).toEqual({ status: "ABERTA", paidCents: 0, balanceCents: 120000 });
    expect(deriveInvoiceView({ ...base, paidCents: 50000 })).toEqual({ status: "PARCIAL", paidCents: 50000, balanceCents: 70000 });
    expect(deriveInvoiceView({ ...base, paidCents: 120000 })).toEqual({ status: "PAGA", paidCents: 120000, balanceCents: 0 });
  });

  it("VENCIDA so com saldo e vencimento ANTES de hoje; no proprio dia nao vence; paga nunca vence", () => {
    expect(deriveInvoiceView({ ...base, dueOn: "2026-12-01", paidCents: 0 }).status).toBe("ABERTA");
    expect(deriveInvoiceView({ ...base, dueOn: "2026-11-30", paidCents: 0 }).status).toBe("VENCIDA");
    expect(deriveInvoiceView({ ...base, dueOn: "2026-11-30", paidCents: 50000 }).status).toBe("VENCIDA");
    expect(deriveInvoiceView({ ...base, dueOn: "2026-11-30", paidCents: 120000 }).status).toBe("PAGA");
  });

  it("rascunho e cancelada mantem a situacao gravada (cancelada sem saldo)", () => {
    expect(deriveInvoiceView({ ...base, status: "RASCUNHO", dueOn: "2020-01-01", paidCents: 0 }).status).toBe("RASCUNHO");
    expect(deriveInvoiceView({ ...base, status: "CANCELADA", dueOn: "2020-01-01", paidCents: 0 })).toMatchObject({ status: "CANCELADA", balanceCents: 0 });
  });

  it("estorno devolve o saldo: soma liquida desconta o que foi estornado", () => {
    const net = netPaidCents([
      { kind: "PAGAMENTO", amountCents: 50000 },
      { kind: "PAGAMENTO", amountCents: 70000 },
      { kind: "ESTORNO", amountCents: 70000 },
    ]);
    expect(net).toBe(50000);
    expect(deriveInvoiceView({ ...base, paidCents: net })).toMatchObject({ status: "PARCIAL", balanceCents: 70000 });
  });
});

describe("conferencia de novo pagamento", () => {
  const open = { status: "ABERTA" as const, paidCents: 50000, amountOfInvoiceCents: 120000 };
  it("aceita ate o saldo exato e recusa acima, zero, negativo, fracao e cobranca que nao esta ABERTA", () => {
    expect(checkNewPayment({ ...open, amountCents: 70000 })).toEqual({ ok: true });
    expect(checkNewPayment({ ...open, amountCents: 70001 })).toEqual({ ok: false, code: "OVER_BALANCE" });
    for (const amountCents of [0, -5, 10.5, Number.NaN, 100_000_001]) expect(checkNewPayment({ ...open, amountCents })).toEqual({ ok: false, code: "INVALID_AMOUNT" });
    for (const status of ["RASCUNHO", "CANCELADA"] as const) expect(checkNewPayment({ ...open, status, amountCents: 100 })).toEqual({ ok: false, code: "NOT_OPEN" });
  });
});
