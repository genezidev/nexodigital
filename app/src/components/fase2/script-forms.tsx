"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { ConfirmAction } from "@/components/app/confirm-action";
import { Field } from "@/components/app/field";
import { FormDialog } from "@/components/app/form-dialog";
import { applyApiError } from "@/components/app/form-utils";
import { ReasonDialog } from "@/components/app/reason-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError, api } from "@/lib/api/client";
import { scriptForm } from "@/lib/forms-fase2";

type Values = z.input<typeof scriptForm>;
export interface ScriptDefaults {
  title: string;
  documentUrl: string;
}

const EMPTY: ScriptDefaults = { title: "", documentUrl: "" };

/**
 * Cria ou edita (so em rascunho) o roteiro: titulo e o link do documento (Google Drive ou outro). O roteiro e escrito em outro lugar;
 * aqui so se registra e se compartilha o link, para o cliente abrir e baixar. Roteiros antigos mantem os demais campos como estavam.
 */
export function ScriptFormDialog({ clientId, scriptId, defaults }: { clientId: string; scriptId?: string; defaults?: ScriptDefaults }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values, unknown, z.output<typeof scriptForm>>({ resolver: zodResolver(scriptForm), defaultValues: defaults ?? EMPTY });

  async function onSubmit(v: z.output<typeof scriptForm>) {
    setFormError(null);
    const body = { title: v.title, documentUrl: v.documentUrl || null };
    try {
      if (scriptId) await api.patchScript(clientId, scriptId, body);
      else {
        const created = await api.createScript(clientId, body);
        router.push(`/admin/scripts/${created.id}?client=${clientId}`);
      }
      toast.success(scriptId ? "Roteiro salvo." : `Roteiro "${v.title}" criado.`);
      setOpen(false);
      if (!scriptId) reset();
      router.refresh();
    } catch (error) {
      applyApiError<Values>(error, { setError, fieldMap: { title: "title", documentUrl: "documentUrl" }, setFormError, fallback: "Não foi possível salvar o roteiro." });
    }
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={(n) => {
        setOpen(n);
        if (!n) setFormError(null);
      }}
      trigger={
        scriptId ? (
          <Button variant="outline">Editar roteiro</Button>
        ) : (
          <Button>
            <Plus aria-hidden="true" /> Novo roteiro
          </Button>
        )
      }
      title={scriptId ? "Editar roteiro" : "Novo roteiro"}
      description="O roteiro nasce como rascunho (só a agência vê). Escreva o roteiro onde preferir e cole aqui o link do arquivo: depois de enviado, o cliente abre o link e baixa."
      submitLabel={scriptId ? "Salvar roteiro" : "Criar roteiro"}
      submitting={isSubmitting}
      formError={formError}
      onSubmit={handleSubmit(onSubmit)}
    >
      <Field id="sc-title" label="Título" error={errors.title?.message}>
        <Input id="sc-title" autoComplete="off" aria-invalid={errors.title ? true : undefined} {...register("title")} />
      </Field>
      <Field id="sc-doc" label="Link do roteiro (Google Drive)" hint="Endereço https. No Drive, deixe o compartilhamento como “qualquer pessoa com o link” para o cliente conseguir abrir." error={errors.documentUrl?.message}>
        <Input id="sc-doc" inputMode="url" autoComplete="off" aria-invalid={errors.documentUrl ? true : undefined} {...register("documentUrl")} />
      </Field>
    </FormDialog>
  );
}

const FORWARD_LABEL: Record<string, string> = {
  ENVIADO: "Enviar ao cliente",
  AGUARDANDO_GRAVACAO: "Liberar para gravação",
  EM_EDICAO: "Iniciar edição",
  AGUARDANDO_APROVACAO: "Enviar para aprovação",
  FINALIZADO: "Marcar como finalizado",
  PUBLICADO: "Marcar como publicado",
};

/** So as transicoes permitidas pela maquina de estados do roteiro (calculadas na pagina). */
export function ScriptStatusPanel({ clientId, scriptId, targets, from }: { clientId: string; scriptId: string; targets: string[]; from: string }) {
  // Spec 0011: saindo de "enviado", os dois caminhos da agencia passam por cima da aprovacao do cliente ou voltam atras.
  const label = (t: string) => (from === "ENVIADO" && t === "AGUARDANDO_GRAVACAO" ? "Liberar sem a aprovação do cliente" : t === "RASCUNHO" ? "Voltar para rascunho" : (FORWARD_LABEL[t] ?? t));
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function move(to: string) {
    setBusy(true);
    try {
      await api.setScriptStatus(clientId, scriptId, { to });
      toast.success("Status do roteiro atualizado.");
      router.refresh();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Não foi possível mudar o status.");
    } finally {
      setBusy(false);
      setPending(null);
    }
  }
  if (targets.length === 0) return <p className="text-sm text-muted-foreground">Nenhuma ação de status disponível agora.</p>;
  return (
    <div className="flex flex-wrap gap-2">
      {targets.map((t) => (
        <Button key={t} variant={t === "ENVIADO" ? "default" : "outline"} disabled={busy} onClick={() => (t === "ENVIADO" ? setPending(t) : void move(t))}>
          {label(t)}
        </Button>
      ))}
      <ConfirmAction
        open={pending === "ENVIADO"}
        onOpenChange={(o) => !o && setPending(null)}
        title="Enviar o roteiro ao cliente?"
        description="O cliente passa a ver o roteiro e suas instruções. Depois de enviado, o roteiro não é mais editado."
        confirmLabel="Enviar ao cliente"
        successMessage="Roteiro enviado ao cliente."
        destructive={false}
        action={() => api.setScriptStatus(clientId, scriptId, { to: "ENVIADO" })}
      />
    </div>
  );
}

/** ENVIADA: confirmar ou pedir regravacao. RECEBIDA (ja confirmada): so pedir regravacao (o servico ja aceita; ex.: o audio ruim so aparece depois). */
export function RecordingReviewActions({ clientId, recordingId, received = false }: { clientId: string; recordingId: string; received?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-wrap gap-2">
      {received ? null : <Button onClick={() => setOpen(true)}>Confirmar recebimento</Button>}
      <ConfirmAction
        open={open}
        onOpenChange={setOpen}
        title="Confirmar o recebimento da gravação?"
        description="O roteiro passa para “Gravação recebida”. A confirmação fica registrada com o seu nome e o horário."
        confirmLabel="Confirmar recebimento"
        successMessage="Gravação confirmada."
        destructive={false}
        action={() => api.confirmRecording(clientId, recordingId)}
      />
      <ReasonDialog
        trigger={<Button variant="outline">Pedir regravação</Button>}
        title="Pedir regravação"
        description="A justificativa fica visível ao cliente, e o roteiro volta a aguardar gravação."
        submitLabel="Pedir regravação"
        successMessage="Regravação solicitada."
        run={(justification) => api.requestRerecording(clientId, recordingId, justification)}
      />
    </div>
  );
}
