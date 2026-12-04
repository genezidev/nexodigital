"use client";

import { Loader2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Field, FormError, describedBy } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError, api } from "@/lib/api/client";
import { hardNavigate } from "@/lib/navigation";

/** Recusas que encerram o pedido de codigo: e preciso voltar ao e-mail e senha. */
const RESTART = new Set(["INVALID_TWO_FACTOR_COOKIE", "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE"]);

/** Segunda etapa do login (spec 0009): codigo do aplicativo ou de recuperacao. */
export function SecondFactorForm({ next, onRestart }: { next: string; onRestart: (message: string | null) => void }) {
  const [backup, setBackup] = useState(false);
  const [code, setCode] = useState("");
  const [trust, setTrust] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hint = backup ? "Um dos códigos guardados na ativação. Cada um vale uma vez." : "Os 6 dígitos que aparecem no aplicativo autenticador.";

  async function submit(event: FormEvent) {
    event.preventDefault();
    const value = backup ? code.trim() : code.replace(/\s/g, "");
    if (!value) {
      setError("Informe o código.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.verifyLoginCode({ code: value, trustDevice: trust }, backup);
      hardNavigate(next);
    } catch (failure) {
      setBusy(false);
      setCode("");
      const message = failure instanceof ApiError ? failure.message : "Não foi possível conferir o código. Tente novamente.";
      if (failure instanceof ApiError && RESTART.has(failure.code)) onRestart(message);
      else setError(message);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5" aria-label="Código de acesso">
      <FormError message={error} />
      <Field id="code" label={backup ? "Código de recuperação" : "Código do aplicativo"} hint={hint}>
        <Input
          id="code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          inputMode={backup ? "text" : "numeric"}
          autoComplete="one-time-code"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={32}
          autoFocus
          aria-describedby={describedBy("code", undefined, hint)}
        />
      </Field>
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input type="checkbox" className="size-5 accent-[var(--primary)]" checked={trust} onChange={(e) => setTrust(e.target.checked)} />
        Não pedir o código neste aparelho por 30 dias
      </label>
      <Button type="submit" variant="brand" disabled={busy} className="w-full">
        {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
        {busy ? "Conferindo…" : "Confirmar"}
      </Button>
      <div className="flex flex-col gap-2">
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setBackup((value) => !value);
            setCode("");
            setError(null);
          }}
        >
          {backup ? "Usar o código do aplicativo" : "Usar um código de recuperação"}
        </Button>
        <Button type="button" variant="ghost" onClick={() => onRestart(null)}>
          Voltar
        </Button>
      </div>
    </form>
  );
}
