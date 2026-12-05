"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/app/field";
import { FormDialog } from "@/components/app/form-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, ApiError, type PurgePreviewDto } from "@/lib/api/client";

type Target = { kind: "client"; id: string } | { kind: "plan"; id: string } | { kind: "planVersion"; id: string } | { kind: "subscription"; clientId: string; id: string };

const TEXT = {
  client: {
    button: "Excluir cliente",
    title: "Excluir este cliente de forma definitiva?",
    warning: "Apaga o cliente e tudo o que é dele, inclusive o financeiro, os contratos, a auditoria e as contas de acesso das pessoas dele. Se a ideia é só parar de atender, use Arquivar.",
    ok: "Cliente excluído.",
    typed: "nome do cliente",
  },
  plan: {
    button: "Excluir",
    title: "Excluir este plano de forma definitiva?",
    warning: "Apaga todas as versões do plano e todas as assinaturas feitas com ele, de qualquer cliente, com os ciclos, as peças e as cobranças dessas assinaturas. Se a ideia é só parar de vender, use Desativar.",
    ok: "Plano excluído.",
    typed: "nome do plano",
  },
  planVersion: {
    button: "Excluir",
    title: "Excluir esta versão antiga do plano?",
    warning: "Apaga só esta versão. As outras versões continuam. Uma versão com assinaturas não pode ser excluída por aqui.",
    ok: "Versão excluída.",
    typed: "nome do plano",
  },
  subscription: {
    button: "Excluir",
    title: "Excluir esta assinatura de forma definitiva?",
    warning: "Apaga a assinatura com os ciclos, as peças, os roteiros ligados às peças, as cobranças e os pagamentos dela. Se a ideia é só parar a cobrança, use Pausar ou Encerrar.",
    ok: "Assinatura excluída.",
    typed: "nome do cliente",
  },
} as const;

const load = (t: Target) => (t.kind === "client" ? api.previewClientPurge(t.id) : t.kind === "plan" ? api.previewPlanPurge(t.id) : t.kind === "planVersion" ? api.previewPlanVersionPurge(t.id) : api.previewSubscriptionPurge(t.clientId, t.id));
const run = (t: Target, confirm: string) => (t.kind === "client" ? api.purgeClient(t.id, confirm) : t.kind === "plan" ? api.purgePlan(t.id, confirm) : t.kind === "planVersion" ? api.purgePlanVersion(t.id, confirm) : api.purgeSubscription(t.clientId, t.id, confirm));
const message = (e: unknown) => (e instanceof ApiError ? e.message : "Não foi possível concluir. Tente novamente.");

/** Exclusao definitiva (so ADMIN): mostra o que vai sair, exige o nome digitado e nao tem desfazer na tela. */
export function PurgeDialog({ target, label, redirectTo }: { target: Target; label: string; redirectTo?: string }) {
  const router = useRouter();
  const t = TEXT[target.kind];
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<PurgePreviewDto | null>(null);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function change(next: boolean) {
    if (busy) return;
    setOpen(next);
    setPreview(null);
    setTyped("");
    setError(null);
    if (next) load(target).then(setPreview, (e) => setError(message(e)));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!preview) return;
    if (typed.trim() !== preview.name.trim()) {
      setError("O nome digitado não confere. Escreva exatamente como aparece.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await run(target, typed);
      toast.success(t.ok);
      setOpen(false);
      if (redirectTo) router.push(redirectTo);
      router.refresh();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={change}
      trigger={
        <Button variant={target.kind === "client" ? "outline" : "ghost"} size={target.kind === "client" ? "default" : "sm"} aria-label={label}>
          <Trash2 aria-hidden="true" />
          {t.button}
        </Button>
      }
      title={t.title}
      description={t.warning}
      submitLabel="Excluir definitivamente"
      busyLabel="Excluindo…"
      submitting={busy}
      formError={error}
      onSubmit={submit}
      destructive
    >
      {preview ? (
        <>
          <div className="rounded-lg border bg-muted/40 p-3 text-sm" data-testid="purge-preview">
            {preview.items.length === 0 ? (
              <p>Não há nada ligado a este cadastro além dele mesmo.</p>
            ) : (
              <>
                <p className="font-medium">Vai ser apagado:</p>
                <ul className="mt-1 list-disc pl-5">
                  {preview.items.map((i) => (
                    <li key={i.label}>
                      {i.label}: {i.count}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {preview.clients.length > 0 ? <p className="mt-2 font-medium">Clientes afetados: {preview.clients.map((c) => c.name).join(", ")}</p> : null}
            <p className="mt-2 text-muted-foreground">Não há como desfazer pela tela. Uma cópia de segurança fica guardada no banco por 14 dias.</p>
          </div>
          <Field id="purge-confirm" label={`Para confirmar, digite o ${t.typed}: ${preview.name}`}>
            <Input id="purge-confirm" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
          </Field>
        </>
      ) : error ? null : (
        <p role="status" className="text-sm text-muted-foreground">
          Conferindo o que está ligado a este cadastro…
        </p>
      )}
    </FormDialog>
  );
}
