"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatCents } from "@/lib/formatting/money";

/**
 * Pagamento por PIX (copia e cola + QR Code). O codigo e o QR vem prontos do servidor, com o SALDO da cobranca: a pessoa
 * nao escolhe valor. O pagamento so passa a constar quando a agencia conferir e registrar (o PIX estatico nao avisa).
 */
export function PixPanel({ code, qrDataUrl, amountCents, beneficiary }: { code: string; qrDataUrl: string; amountCents: number; beneficiary: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      toast.success("Código PIX copiado.");
      window.setTimeout(() => setCopied(false), 3000);
    } catch {
      toast.error("Não foi possível copiar. Selecione o código e copie à mão.");
    }
  }
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={qrDataUrl} alt={`QR Code do PIX no valor de ${formatCents(amountCents)}`} width={200} height={200} className="size-48 shrink-0 rounded-md border bg-white p-2" />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <p className="text-sm">
          Valor: <strong>{formatCents(amountCents)}</strong>
          <br />
          Beneficiário: <strong>{beneficiary}</strong>
        </p>
        <p className="text-sm text-muted-foreground">Confira o nome do beneficiário no seu banco antes de pagar. Depois do pagamento, a agência confere e registra no sistema.</p>
        <label htmlFor="pix-code" className="text-sm font-medium">
          PIX copia e cola
        </label>
        <textarea id="pix-code" readOnly rows={3} value={code} onFocus={(e) => e.currentTarget.select()} className="w-full rounded-md border bg-muted p-2 font-mono text-xs break-all" />
        <div>
          <Button type="button" onClick={() => void copy()}>
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            {copied ? "Copiado" : "Copiar código PIX"}
          </Button>
        </div>
      </div>
    </div>
  );
}
