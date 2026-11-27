"use client";

import { useState } from "react";
import { toast } from "sonner";
import { ApiError, api } from "@/lib/api/client";

// Avisos por e-mail da PROPRIA pessoa. Salva a cada troca; em caso de erro volta ao valor anterior.
export function EmailPreferencesForm({ initial, available }: { initial: { emailImmediate: boolean; emailDigest: boolean }; available: boolean }) {
  const [prefs, setPrefs] = useState(initial);
  const [busy, setBusy] = useState(false);

  async function change(next: { emailImmediate: boolean; emailDigest: boolean }) {
    const before = prefs;
    setPrefs(next);
    setBusy(true);
    try {
      await api.setEmailPreferences(next);
      toast.success("Preferência salva.");
    } catch (error) {
      setPrefs(before);
      toast.error(error instanceof ApiError ? error.message : "Não foi possível salvar agora.");
    } finally {
      setBusy(false);
    }
  }

  const rows = [
    { key: "emailImmediate" as const, label: "E-mail na hora para o que é importante", hint: "Nova cobrança e novo relatório publicado." },
    { key: "emailDigest" as const, label: "Resumo diário às 8h", hint: "Um único e-mail com os avisos que você ainda não leu." },
  ];

  return (
    <fieldset className="flex max-w-md flex-col gap-3" disabled={busy}>
      <legend className="mb-1 text-sm font-medium">Quando você quer receber e-mail</legend>
      {!available ? <p className="text-sm text-muted-foreground">O envio de e-mail ainda não está ativo neste ambiente. As preferências ficam salvas.</p> : null}
      {rows.map((r) => (
        <label key={r.key} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md border bg-card p-3 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring">
          <input type="checkbox" checked={prefs[r.key]} onChange={(e) => void change({ ...prefs, [r.key]: e.target.checked })} className="mt-1 size-4 accent-[var(--primary)]" />
          <span className="flex flex-col">
            <span className="text-sm font-medium">{r.label}</span>
            <span className="text-sm text-muted-foreground">{r.hint}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
