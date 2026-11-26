"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { ConfirmAction } from "@/components/app/confirm-action";
import { Field } from "@/components/app/field";
import { FormDialog } from "@/components/app/form-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, api } from "@/lib/api/client";

// Formularios de contratos e relatorios (agencia). Documentos SO por link. Campos simples controlados: quem decide e o
// servidor (strictObject + regras do servico + gatilhos do banco); o erro volta escrito no proprio formulario.

const nz = (v: string) => (v.trim() === "" ? null : v.trim());

/** Casca para um formulario de um passo: guarda o erro, fecha, avisa e recarrega a pagina do servidor. */
function useDialogAction(success: string, onClosed?: () => void) {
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
      setError(err instanceof ApiError ? err.message : "Não foi possível concluir. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }
  return { open, setOpen: (o: boolean) => { setOpen(o); if (!o) setError(null); }, busy, error, run };
}

// ---------- contratos ----------

export function NewContractDialog({ clientId }: { clientId: string }) {
  const [title, setTitle] = useState("");
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [documentUrl, setDocumentUrl] = useState("");
  const [signingUrl, setSigningUrl] = useState("");
  const d = useDialogAction("Contrato criado como rascunho.", () => { setTitle(""); setDocumentUrl(""); setSigningUrl(""); setStartsOn(""); setEndsOn(""); });
  return (
    <FormDialog
      open={d.open}
      onOpenChange={d.setOpen}
      trigger={<Button><Plus aria-hidden="true" /> Novo contrato</Button>}
      title="Novo contrato"
      description="O documento fica no seu serviço de arquivos (Drive, Dropbox...); aqui entra só o link. Nasce como rascunho e só aparece ao cliente depois que você enviar e compartilhar."
      submitLabel="Criar contrato"
      submitting={d.busy}
      formError={d.error}
      onSubmit={(e) => void d.run(e, () => api.createContract(clientId, { title, startsOn: nz(startsOn), endsOn: nz(endsOn), documentUrl, signingUrl: nz(signingUrl) }))}
      wide
    >
      <Field id="ct-title" label="Título"><Input id="ct-title" value={title} onChange={(e) => setTitle(e.target.value)} autoComplete="off" /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="ct-start" label="Início da vigência"><Input id="ct-start" type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} /></Field>
        <Field id="ct-end" label="Fim da vigência"><Input id="ct-end" type="date" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} /></Field>
      </div>
      <Field id="ct-doc" label="Link do documento" hint="Endereço https do contrato. Deixe o arquivo com acesso para quem precisa abrir.">
        <Input id="ct-doc" inputMode="url" value={documentUrl} onChange={(e) => setDocumentUrl(e.target.value)} autoComplete="off" />
      </Field>
      <Field id="ct-sign" label="Link de assinatura (opcional)"><Input id="ct-sign" inputMode="url" value={signingUrl} onChange={(e) => setSigningUrl(e.target.value)} autoComplete="off" /></Field>
    </FormDialog>
  );
}

export interface ContractLite {
  id: string;
  title: string;
  status: string;
  visibility: string;
  signedBy: string | null;
  signedOn: string | null;
}

export function NewContractVersionDialog({ clientId, contractId }: { clientId: string; contractId: string }) {
  const [documentUrl, setDocumentUrl] = useState("");
  const [note, setNote] = useState("");
  const d = useDialogAction("Nova versão do documento registrada.", () => { setDocumentUrl(""); setNote(""); });
  return (
    <FormDialog
      open={d.open}
      onOpenChange={d.setOpen}
      trigger={<Button variant="outline" size="sm">Nova versão do documento</Button>}
      title="Nova versão do documento"
      description="A versão anterior continua no histórico e nunca muda."
      submitLabel="Registrar versão"
      submitting={d.busy}
      formError={d.error}
      onSubmit={(e) => void d.run(e, () => api.addContractVersion(clientId, contractId, { documentUrl, note: nz(note) }))}
    >
      <Field id="cv-doc" label="Link do novo documento"><Input id="cv-doc" inputMode="url" value={documentUrl} onChange={(e) => setDocumentUrl(e.target.value)} autoComplete="off" /></Field>
      <Field id="cv-note" label="O que mudou (opcional)"><Input id="cv-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></Field>
    </FormDialog>
  );
}

export function MarkSignedDialog({ clientId, contractId }: { clientId: string; contractId: string }) {
  const [signedBy, setSignedBy] = useState("");
  const [signedOn, setSignedOn] = useState(new Date().toLocaleDateString("en-CA"));
  const [evidence, setEvidence] = useState("");
  const d = useDialogAction("Contrato marcado como assinado.");
  return (
    <FormDialog
      open={d.open}
      onOpenChange={d.setOpen}
      trigger={<Button size="sm">Marcar como assinado</Button>}
      title="Marcar como assinado"
      description="O sistema nunca afirma assinatura sem prova: informe o link do documento assinado, a data e o nome de quem assinou."
      submitLabel="Marcar como assinado"
      submitting={d.busy}
      formError={d.error}
      onSubmit={(e) => void d.run(e, () => api.patchContract(clientId, contractId, { status: "ASSINADO", signedBy, signedOn, signedEvidenceUrl: evidence }))}
    >
      <Field id="sg-by" label="Nome de quem assinou"><Input id="sg-by" value={signedBy} onChange={(e) => setSignedBy(e.target.value)} autoComplete="off" /></Field>
      <Field id="sg-on" label="Data da assinatura"><Input id="sg-on" type="date" value={signedOn} onChange={(e) => setSignedOn(e.target.value)} /></Field>
      <Field id="sg-ev" label="Link do documento assinado"><Input id="sg-ev" inputMode="url" value={evidence} onChange={(e) => setEvidence(e.target.value)} autoComplete="off" /></Field>
    </FormDialog>
  );
}

type Confirm = { title: string; description: ReactNode; label: string; patch: Record<string, unknown>; ok: string; destructive?: boolean };

export function ContractStateButtons({ clientId, contract }: { clientId: string; contract: ContractLite }) {
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const items: { label: string; c: Confirm }[] = [];
  if (contract.status === "RASCUNHO") items.push({ label: "Enviar", c: { title: "Marcar como enviado?", description: "O contrato passa para “Enviado”. Depois você pode compartilhá-lo com o dono do cliente.", label: "Marcar como enviado", patch: { status: "ENVIADO" }, ok: "Contrato marcado como enviado." } });
  if (contract.status !== "RASCUNHO" && contract.visibility === "INTERNO") items.push({ label: "Compartilhar com o cliente", c: { title: "Compartilhar com o cliente?", description: "O dono do cliente passa a ver este contrato e é avisado no sino. O colaborador nunca vê contratos.", label: "Compartilhar", patch: { visibility: "COMPARTILHADO" }, ok: "Contrato compartilhado." } });
  if (contract.visibility === "COMPARTILHADO") items.push({ label: "Deixar de compartilhar", c: { title: "Deixar de compartilhar?", description: "O dono do cliente deixa de ver este contrato.", label: "Deixar de compartilhar", patch: { visibility: "INTERNO" }, ok: "Contrato voltou a ser interno.", destructive: true } });
  if (contract.status === "ENVIADO" || contract.status === "ASSINADO") items.push({ label: "Encerrar", c: { title: "Encerrar este contrato?", description: "Contrato encerrado não reabre e não recebe versão nova. O histórico fica.", label: "Encerrar contrato", patch: { status: "ENCERRADO" }, ok: "Contrato encerrado.", destructive: true } });
  return (
    <>
      {items.map((i) => (
        <Button key={i.label} variant="outline" size="sm" onClick={() => setConfirm(i.c)}>
          {i.label}
        </Button>
      ))}
      {confirm ? (
        <ConfirmAction open onOpenChange={(o) => !o && setConfirm(null)} title={confirm.title} description={confirm.description} confirmLabel={confirm.label} successMessage={confirm.ok} destructive={Boolean(confirm.destructive)} action={() => api.patchContract(clientId, contract.id, confirm.patch)} />
      ) : null}
    </>
  );
}

// ---------- relatorios ----------

export interface ReportDraftValues {
  periodStart: string;
  periodEnd: string;
  summary: string;
  highlights: string;
  limitations: string;
  learnings: string;
  nextSteps: string;
  documentUrl: string;
}
const EMPTY_REPORT: ReportDraftValues = { periodStart: "", periodEnd: "", summary: "", highlights: "", limitations: "", learnings: "", nextSteps: "", documentUrl: "" };

function reportBody(v: ReportDraftValues) {
  return { periodStart: v.periodStart, periodEnd: v.periodEnd, summary: v.summary, highlights: nz(v.highlights), limitations: nz(v.limitations), learnings: nz(v.learnings), nextSteps: nz(v.nextSteps), documentUrl: nz(v.documentUrl) };
}

function ReportFields({ v, set }: { v: ReportDraftValues; set: (patch: Partial<ReportDraftValues>) => void }) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="rp-start" label="Início do período"><Input id="rp-start" type="date" value={v.periodStart} onChange={(e) => set({ periodStart: e.target.value })} /></Field>
        <Field id="rp-end" label="Fim do período"><Input id="rp-end" type="date" value={v.periodEnd} onChange={(e) => set({ periodEnd: e.target.value })} /></Field>
      </div>
      <Field id="rp-summary" label="Resumo executivo"><Textarea id="rp-summary" rows={4} value={v.summary} onChange={(e) => set({ summary: e.target.value })} /></Field>
      <Field id="rp-high" label="Destaques (opcional)"><Textarea id="rp-high" rows={2} value={v.highlights} onChange={(e) => set({ highlights: e.target.value })} /></Field>
      <Field id="rp-lim" label="Limitações (opcional)"><Textarea id="rp-lim" rows={2} value={v.limitations} onChange={(e) => set({ limitations: e.target.value })} /></Field>
      <Field id="rp-learn" label="Aprendizados (opcional)"><Textarea id="rp-learn" rows={2} value={v.learnings} onChange={(e) => set({ learnings: e.target.value })} /></Field>
      <Field id="rp-next" label="Próximos passos (opcional)"><Textarea id="rp-next" rows={2} value={v.nextSteps} onChange={(e) => set({ nextSteps: e.target.value })} /></Field>
      <Field id="rp-doc" label="Link do PDF (opcional)" hint="O PDF fica no seu serviço de arquivos; aqui entra só o link."><Input id="rp-doc" inputMode="url" value={v.documentUrl} onChange={(e) => set({ documentUrl: e.target.value })} autoComplete="off" /></Field>
    </>
  );
}

export function NewReportDialog({ clientId }: { clientId: string }) {
  const [kind, setKind] = useState("MENSAL");
  const [title, setTitle] = useState("");
  const [v, setV] = useState(EMPTY_REPORT);
  const d = useDialogAction("Relatório criado como rascunho.", () => { setTitle(""); setV(EMPTY_REPORT); });
  return (
    <FormDialog
      open={d.open}
      onOpenChange={d.setOpen}
      trigger={<Button><Plus aria-hidden="true" /> Novo relatório</Button>}
      title="Novo relatório"
      description="Nasce como rascunho. O cliente só vê depois que o administrador publicar; publicado vira um retrato que não muda."
      submitLabel="Criar rascunho"
      submitting={d.busy}
      formError={d.error}
      onSubmit={(e) => void d.run(e, () => api.createReport(clientId, { kind, title, ...reportBody(v) }))}
      wide
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="rp-kind" label="Tipo">
          <NativeSelect id="rp-kind" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="MENSAL">Mensal</option>
            <option value="AUDITORIA_INICIAL">Auditoria inicial</option>
            <option value="OUTRO">Outro</option>
          </NativeSelect>
        </Field>
        <Field id="rp-title" label="Título"><Input id="rp-title" value={title} onChange={(e) => setTitle(e.target.value)} autoComplete="off" /></Field>
      </div>
      <ReportFields v={v} set={(p) => setV((cur) => ({ ...cur, ...p }))} />
    </FormDialog>
  );
}

export function EditReportDraftDialog({ clientId, versionId, initial }: { clientId: string; versionId: string; initial: ReportDraftValues }) {
  const [v, setV] = useState(initial);
  const d = useDialogAction("Rascunho salvo.");
  return (
    <FormDialog
      open={d.open}
      onOpenChange={d.setOpen}
      trigger={<Button variant="outline" size="sm">Editar rascunho</Button>}
      title="Editar rascunho"
      submitLabel="Salvar rascunho"
      submitting={d.busy}
      formError={d.error}
      onSubmit={(e) => void d.run(e, () => api.putReportDraft(clientId, versionId, reportBody(v)))}
      wide
    >
      <ReportFields v={v} set={(p) => setV((cur) => ({ ...cur, ...p }))} />
    </FormDialog>
  );
}

export function PublishReportButton({ clientId, versionId, title }: { clientId: string; versionId: string; title: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>Publicar</Button>
      <ConfirmAction
        open={open}
        onOpenChange={setOpen}
        title="Publicar este relatório?"
        description={`“${title}” passa a aparecer para o cliente (dono e colaboradores, que são avisados no sino). Publicado vira um retrato que não muda: para corrigir, você cria uma nova versão.`}
        confirmLabel="Publicar relatório"
        successMessage="Relatório publicado."
        destructive={false}
        action={() => api.publishReportVersion(clientId, versionId)}
      />
    </>
  );
}

export function NewReportVersionButton({ clientId, reportId }: { clientId: string; reportId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>Corrigir (nova versão)</Button>
      <ConfirmAction
        open={open}
        onOpenChange={setOpen}
        title="Criar uma nova versão para corrigir?"
        description="Nasce um rascunho a partir da versão atual. O cliente continua vendo a publicada até você publicar a nova."
        confirmLabel="Criar nova versão"
        successMessage="Nova versão criada como rascunho."
        destructive={false}
        action={() => api.startNewReportVersion(clientId, reportId)}
      />
    </>
  );
}
