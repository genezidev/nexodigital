"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCents } from "@/lib/formatting/money";
import { PAYMENT_METHOD_LABEL, formatDay } from "@/lib/labels";

export interface ReceiptData {
  number: string | null;
  issuedAt: string;
  payer: string;
  receiver: { name: string | null; document: string | null; city: string | null };
  amountCents: number;
  amountInWords: string | null;
  description: string;
  competence: string;
  paidOn: string | null;
  method: string | null;
  reference: string | null;
  invoiceAmountCents: number;
  remainingCents: number;
  cancelled: boolean;
}

/** Comprovante de pagamento (recibo). Sem valor fiscal: a frase aparece sempre. Imprime so o documento (ver globals.css). */
export function ReceiptView({ r }: { r: ReceiptData }) {
  return (
    <div className="flex flex-col gap-4">
      <div data-no-print className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Use “Imprimir” para guardar em PDF ou imprimir.</p>
        <Button type="button" onClick={() => window.print()}>
          <Printer aria-hidden="true" /> Imprimir recibo
        </Button>
      </div>
      <article aria-label={`Recibo ${r.number ?? ""}`} className="relative mx-auto w-full max-w-2xl rounded-lg border bg-card p-6 shadow-xs print:border-0 print:p-0 print:shadow-none">
        {r.cancelled ? (
          <p role="status" className="mb-4 rounded-md border border-destructive/50 p-3 text-center text-base font-bold text-destructive">
            RECIBO CANCELADO: o pagamento foi estornado
          </p>
        ) : null}
        <header className="mb-6 flex flex-wrap items-baseline justify-between gap-2 border-b pb-4">
          <h1 className="text-xl font-bold">Recibo de pagamento</h1>
          <p className="text-sm">
            Nº <strong>{r.number ?? "—"}</strong>
          </p>
        </header>
        <p className="mb-6 text-base leading-relaxed">
          Recebemos de <strong>{r.payer}</strong> a quantia de <strong>{formatCents(r.amountCents)}</strong>
          {r.amountInWords ? <> ({r.amountInWords})</> : null}, referente a <strong>{r.description}</strong> (competência {r.competence}).
        </p>
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">Data do pagamento</dt>
            <dd className="font-medium">{formatDay(r.paidOn)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Forma de pagamento</dt>
            <dd className="font-medium">{r.method ? (PAYMENT_METHOD_LABEL[r.method] ?? r.method) : "—"}</dd>
          </div>
          {r.reference ? (
            <div>
              <dt className="text-muted-foreground">Referência</dt>
              <dd className="font-medium break-all">{r.reference}</dd>
            </div>
          ) : null}
          <div>
            <dt className="text-muted-foreground">Valor da cobrança</dt>
            <dd className="font-medium">{formatCents(r.invoiceAmountCents)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Saldo restante da cobrança</dt>
            <dd className="font-medium">{formatCents(r.remainingCents)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Emitido em</dt>
            <dd className="font-medium">{formatDay(r.issuedAt)}</dd>
          </div>
        </dl>
        <footer className="mt-8 border-t pt-4 text-sm">
          <p>
            <strong>Recebedor:</strong> {r.receiver.name ?? "Agência (dados não cadastrados)"}
            {r.receiver.document ? ` · ${r.receiver.document}` : ""}
          </p>
          {r.receiver.city ? <p>{r.receiver.city}</p> : null}
          <p className="mt-3 text-xs text-muted-foreground">Comprovante de pagamento sem valor fiscal. Não substitui nota fiscal.</p>
        </footer>
      </article>
    </div>
  );
}
