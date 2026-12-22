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

export type ItemKind = "reminder" | "meeting" | "improvement" | "metric" | "link_metric" | "link_page" | "link_button" | "invoice" | "contract" | "content" | "script";
type Target =
  | { kind: "client"; id: string }
  | { kind: "plan"; id: string }
  | { kind: "planVersion"; id: string }
  | { kind: "subscription"; clientId: string; id: string }
  | { kind: "item"; item: ItemKind; clientId: string; id: string };

// Itens avulsos (lote 2): a tela diz o que sai junto; so cobranca com pagamento e contrato enviado pedem a palavra digitada.
const ITEM_TEXT: Record<ItemKind, { title: string; warning: string; ok: string }> = {
  reminder: { title: "Excluir este lembrete?", warning: "Apaga o lembrete e os avisos que ele já mandou para o sino. Se a ideia é só parar os próximos envios, use Cancelar.", ok: "Lembrete excluído." },
  meeting: { title: "Excluir esta reunião?", warning: "Apaga a reunião com a ata, as decisões e as tarefas dela. Se ela só não vai acontecer, marque como Cancelada.", ok: "Reunião excluída." },
  improvement: { title: "Excluir esta melhoria?", warning: "Apaga a melhoria e as evidências dela. Se ela só não vale mais, marque como Cancelada.", ok: "Melhoria excluída." },
  metric: { title: "Excluir este número?", warning: "Apaga o número e as correções feitas sobre ele. Relatórios já publicados não mudam.", ok: "Número excluído." },
  link_metric: { title: "Excluir este número de link?", warning: "Apaga o número e as correções feitas sobre ele.", ok: "Número excluído." },
  link_page: { title: "Excluir esta página de links?", warning: "Apaga a página com os botões e todos os números dela. Se ela só saiu do ar, use Desativar.", ok: "Página excluída." },
  link_button: { title: "Excluir este botão?", warning: "Apaga o botão e os números de cliques dele. Se ele só saiu do ar, use Desativar.", ok: "Botão excluído." },
  invoice: { title: "Excluir esta cobrança?", warning: "Apaga a cobrança com os pagamentos, estornos e recibos dela. Os números de recibo já emitidos não são usados de novo. Se a ideia é só parar de cobrar, use Cancelar.", ok: "Cobrança excluída." },
  content: { title: "Excluir este conteúdo?", warning: "Apaga a peça com as versões, aprovações e comentários dela; some também para o cliente, inclusive de Meus posts. Roteiros ligados continuam.", ok: "Conteúdo excluído." },
  script: { title: "Excluir este roteiro?", warning: "Apaga o roteiro com as cenas, gravações e comentários dele; some também para o cliente.", ok: "Roteiro excluído." },
  contract: { title: "Excluir este contrato?", warning: "Apaga o contrato com todas as versões dele. Se ele só acabou, use Encerrar.", ok: "Contrato excluído." },
};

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

const load = (t: Target) => (t.kind === "item" ? api.previewItemPurge(t.clientId, t.item, t.id) : t.kind === "client" ? api.previewClientPurge(t.id) : t.kind === "plan" ? api.previewPlanPurge(t.id) : t.kind === "planVersion" ? api.previewPlanVersionPurge(t.id) : api.previewSubscriptionPurge(t.clientId, t.id));
const run = (t: Target, confirm: string) => (t.kind === "item" ? api.purgeItem(t.clientId, t.item, t.id, confirm) : t.kind === "client" ? api.purgeClient(t.id, confirm) : t.kind === "plan" ? api.purgePlan(t.id, confirm) : t.kind === "planVersion" ? api.purgePlanVersion(t.id, confirm) : api.purgeSubscription(t.clientId, t.id, confirm));
const message = (e: unknown) => (e instanceof ApiError ? e.message : "Não foi possível concluir. Tente novamente.");

/** Exclusao definitiva (so ADMIN): mostra o que vai sair, exige o nome digitado e nao tem desfazer na tela. */
export function PurgeDialog({ target, label, redirectTo }: { target: Target; label: string; redirectTo?: string }) {
  const router = useRouter();
  const item = target.kind === "item";
  const t = item ? { ...ITEM_TEXT[target.item], button: "Excluir", typed: "" } : TEXT[target.kind];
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
    if (item ? preview.word && typed.trim() !== preview.word : typed.trim() !== preview.name.trim()) {
      setError(item ? `Digite ${preview.word} para confirmar.` : "O nome digitado não confere. Escreva exatamente como aparece.");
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
      submitLabel={item ? "Excluir" : "Excluir definitivamente"}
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
          {item && !preview.word ? null : (
            <Field id="purge-confirm" label={item ? `Para confirmar, digite ${preview.word}` : `Para confirmar, digite o ${t.typed}: ${preview.name}`}>
              <Input id="purge-confirm" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
            </Field>
          )}
        </>
      ) : error ? null : (
        <p role="status" className="text-sm text-muted-foreground">
          Conferindo o que está ligado a este cadastro…
        </p>
      )}
    </FormDialog>
  );
}
