"use client";

import { Link2, Pencil, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Field } from "@/components/app/field";
import { FormDialog } from "@/components/app/form-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, api } from "@/lib/api/client";
import { CATEGORY_LABEL, nextStatuses, STATUS_LABEL, type ImprovementCategory, type ImprovementStatus, type ImprovementVisibility } from "@/server/domain/improvement-state";

// Formularios de melhorias (agencia). Quem decide e o servidor (strictObject, maquina de status, gatilhos do banco); o erro
// volta escrito no proprio formulario. Nada nasce concluido, e o beneficio observado so aparece ao concluir.

const nz = (v: string) => (v.trim() === "" ? null : v.trim());

export function describe(err: unknown, fallback: string): string {
  if (!(err instanceof ApiError)) return fallback;
  const fields = Object.values(err.fields);
  return fields.length > 0 ? fields.join(" ") : err.message;
}

export function useDialogAction(success: string, onClosed?: () => void) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(e: FormEvent<HTMLFormElement>, action: () => Promise<unknown>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await action();
      toast.success(success);
      setOpen(false);
      onClosed?.();
      router.refresh();
    } catch (err) {
      setError(describe(err, "Não foi possível concluir. Tente novamente."));
    } finally {
      setBusy(false);
    }
  }
  return { open, setOpen: (o: boolean) => { setOpen(o); if (!o) setError(null); }, busy, error, run };
}

export function NewImprovementDialog({ clientId }: { clientId: string }) {
  const [category, setCategory] = useState<ImprovementCategory>("BONUS");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [expectedBenefit, setExpectedBenefit] = useState("");
  const [occurredOn, setOccurredOn] = useState("");
  const d = useDialogAction("Melhoria registrada como interna e planejada.", () => { setTitle(""); setDescription(""); setExpectedBenefit(""); setOccurredOn(""); });
  return (
    <FormDialog
      open={d.open}
      onOpenChange={d.setOpen}
      trigger={<Button><Plus aria-hidden="true" /> Nova melhoria</Button>}
      title="Nova melhoria"
      description="Registra o que a agência faz para o cliente. Nasce interna e planejada: o cliente só vê depois de concluída e compartilhada pelo administrador. Bônus e adicionais não consomem a cota de peças do plano."
      submitLabel="Registrar"
      submitting={d.busy}
      formError={d.error}
      wide
      onSubmit={(e) => void d.run(e, () => api.createImprovement(clientId, { category, title, description, expectedBenefit: nz(expectedBenefit), occurredOn }))}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="im-cat" label="Categoria">
          <NativeSelect id="im-cat" value={category} onChange={(e) => setCategory(e.target.value as ImprovementCategory)}>
            {(Object.keys(CATEGORY_LABEL) as ImprovementCategory[]).map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
          </NativeSelect>
        </Field>
        <Field id="im-date" label="Data"><Input id="im-date" type="date" value={occurredOn} onChange={(e) => setOccurredOn(e.target.value)} /></Field>
      </div>
      <Field id="im-title" label="Título"><Input id="im-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} autoComplete="off" /></Field>
      <Field id="im-desc" label="O que foi ou será feito"><Textarea id="im-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} rows={3} /></Field>
      <Field id="im-exp" label="Benefício esperado (opcional)" hint="O que se espera ganhar. É uma expectativa, não um resultado."><Textarea id="im-exp" value={expectedBenefit} onChange={(e) => setExpectedBenefit(e.target.value)} maxLength={1000} rows={2} /></Field>
    </FormDialog>
  );
}

export interface EditableImprovement {
  id: string;
  title: string;
  description: string;
  expectedBenefit: string | null;
  observedBenefit: string | null;
  occurredOn: string;
  status: ImprovementStatus;
}

export function EditImprovementDialog({ clientId, i }: { clientId: string; i: EditableImprovement }) {
  const [title, setTitle] = useState(i.title);
  const [description, setDescription] = useState(i.description);
  const [expectedBenefit, setExpectedBenefit] = useState(i.expectedBenefit ?? "");
  const [observedBenefit, setObservedBenefit] = useState(i.observedBenefit ?? "");
  const [occurredOn, setOccurredOn] = useState(i.occurredOn);
  const d = useDialogAction("Melhoria atualizada.");
  return (
    <FormDialog
      open={d.open}
      onOpenChange={d.setOpen}
      trigger={<Button variant="outline" size="sm"><Pencil aria-hidden="true" /> Editar<span className="sr-only"> {i.title}</span></Button>}
      title="Editar melhoria"
      description="Concluída e compartilhada não se edita: deixe de compartilhar para corrigir."
      submitLabel="Salvar"
      submitting={d.busy}
      formError={d.error}
      wide
      onSubmit={(e) => void d.run(e, () => api.editImprovement(clientId, i.id, { title, description, expectedBenefit: nz(expectedBenefit), observedBenefit: i.status === "CONCLUIDA" ? nz(observedBenefit) : null, occurredOn }))}
    >
      <Field id={`ie-title-${i.id}`} label="Título"><Input id={`ie-title-${i.id}`} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} autoComplete="off" /></Field>
      <Field id={`ie-desc-${i.id}`} label="O que foi ou será feito"><Textarea id={`ie-desc-${i.id}`} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} rows={3} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`ie-exp-${i.id}`} label="Benefício esperado"><Textarea id={`ie-exp-${i.id}`} value={expectedBenefit} onChange={(e) => setExpectedBenefit(e.target.value)} maxLength={1000} rows={2} /></Field>
        {i.status === "CONCLUIDA" ? (
          <Field id={`ie-obs-${i.id}`} label="Benefício observado" hint="O que de fato se viu depois de concluir."><Textarea id={`ie-obs-${i.id}`} value={observedBenefit} onChange={(e) => setObservedBenefit(e.target.value)} maxLength={1000} rows={2} /></Field>
        ) : null}
      </div>
      <Field id={`ie-date-${i.id}`} label="Data"><Input id={`ie-date-${i.id}`} type="date" value={occurredOn} onChange={(e) => setOccurredOn(e.target.value)} /></Field>
    </FormDialog>
  );
}

export function ChangeStatusDialog({ clientId, id, title, status }: { clientId: string; id: string; title: string; status: ImprovementStatus }) {
  const options = nextStatuses(status);
  const [to, setTo] = useState<ImprovementStatus>(options[0] ?? status);
  const [observed, setObserved] = useState("");
  const d = useDialogAction("Situação atualizada.", () => setObserved(""));
  if (options.length === 0) return null;
  return (
    <FormDialog
      open={d.open}
      onOpenChange={d.setOpen}
      trigger={<Button variant="outline" size="sm">Mudar situação<span className="sr-only"> de {title}</span></Button>}
      title="Mudar situação"
      description="Cada mudança fica registrada. Concluir não é desfeito: depois de concluída a melhoria é final."
      submitLabel="Salvar situação"
      submitting={d.busy}
      formError={d.error}
      onSubmit={(e) => void d.run(e, () => api.setImprovementStatus(clientId, id, { to, observedBenefit: to === "CONCLUIDA" ? nz(observed) : null }))}
    >
      <Field id={`cs-to-${id}`} label="Nova situação">
        <NativeSelect id={`cs-to-${id}`} value={to} onChange={(e) => setTo(e.target.value as ImprovementStatus)}>
          {options.map((o) => <option key={o} value={o}>{STATUS_LABEL[o]}</option>)}
        </NativeSelect>
      </Field>
      {to === "CONCLUIDA" ? (
        <Field id={`cs-obs-${id}`} label="Benefício observado (opcional)" hint="Só escreva o que de fato foi visto. Sem prova, deixe em branco."><Textarea id={`cs-obs-${id}`} value={observed} onChange={(e) => setObserved(e.target.value)} maxLength={1000} rows={2} /></Field>
      ) : null}
    </FormDialog>
  );
}

export function AddEvidenceDialog({ clientId, id, title }: { clientId: string; id: string; title: string }) {
  const [url, setUrl] = useState("");
  const [label, setLabel] = useState("");
  const d = useDialogAction("Evidência adicionada.", () => { setUrl(""); setLabel(""); });
  return (
    <FormDialog
      open={d.open}
      onOpenChange={d.setOpen}
      trigger={<Button variant="outline" size="sm"><Link2 aria-hidden="true" /> Evidência<span className="sr-only"> de {title}</span></Button>}
      title="Adicionar evidência"
      description="Link https de um print, relatório ou publicação que comprove o que foi feito. A evidência só se acrescenta, nunca se apaga."
      submitLabel="Adicionar"
      submitting={d.busy}
      formError={d.error}
      onSubmit={(e) => void d.run(e, () => api.addImprovementEvidence(clientId, id, { url, label: nz(label) }))}
    >
      <Field id={`ev-url-${id}`} label="Link"><Input id={`ev-url-${id}`} inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} autoComplete="off" /></Field>
      <Field id={`ev-label-${id}`} label="Nome (opcional)"><Input id={`ev-label-${id}`} value={label} onChange={(e) => setLabel(e.target.value)} maxLength={120} autoComplete="off" /></Field>
    </FormDialog>
  );
}

export function ShareToggleButton({ clientId, id, title, visibility }: { clientId: string; id: string; title: string; visibility: ImprovementVisibility }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const shared = visibility === "COMPARTILHADO";
  async function toggle() {
    setBusy(true);
    try {
      await api.setImprovementVisibility(clientId, id, shared ? "INTERNO" : "COMPARTILHADO");
      toast.success(shared ? "Deixou de ser compartilhada." : "Compartilhada. O cliente vê quando estiver concluída.");
      router.refresh();
    } catch (err) {
      toast.error(describe(err, "Não foi possível alterar agora."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Button type="button" variant="secondary" size="sm" onClick={() => void toggle()} disabled={busy}>
      {shared ? "Deixar de compartilhar" : "Compartilhar com o cliente"}
      <span className="sr-only"> {title}</span>
    </Button>
  );
}
