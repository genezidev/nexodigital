"use client";

import { Plus } from "lucide-react";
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

// Formularios da central de links (agencia). Cadastro manual: o sistema nao acessa o endereco informado. Quem decide e o
// servidor (strictObject, regras do servico, gatilhos do banco); o erro volta escrito no proprio formulario.

const nz = (v: string) => (v.trim() === "" ? null : v.trim());

function describe(err: unknown, fallback: string): string {
  if (!(err instanceof ApiError)) return fallback;
  const fields = Object.values(err.fields);
  return fields.length > 0 ? fields.join(" ") : err.message;
}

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
      setError(describe(err, "Não foi possível concluir. Tente novamente."));
    } finally {
      setBusy(false);
    }
  }
  return { open, setOpen: (o: boolean) => { setOpen(o); if (!o) setError(null); }, busy, error, run, setError };
}

export interface PageOption {
  id: string;
  title: string;
  active: boolean;
  buttons: { id: string; label: string; active: boolean }[];
}

export function NewLinkPageDialog({ clientId }: { clientId: string }) {
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const d = useDialogAction("Página cadastrada.", () => { setTitle(""); setUrl(""); });
  return (
    <FormDialog
      open={d.open}
      onOpenChange={d.setOpen}
      trigger={<Button variant="outline"><Plus aria-hidden="true" /> Nova página</Button>}
      title="Nova página de links"
      description="A página de links do cliente (por exemplo, a da bio do Instagram). O sistema não acessa esse endereço: os números são digitados por você."
      submitLabel="Cadastrar página"
      submitting={d.busy}
      formError={d.error}
      onSubmit={(e) => void d.run(e, () => api.createLinkPage(clientId, { title, url }))}
    >
      <Field id="lp-title" label="Nome da página"><Input id="lp-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} autoComplete="off" /></Field>
      <Field id="lp-url" label="Endereço da página" hint="Endereço https, como https://exemplo.com.br/nomedocliente."><Input id="lp-url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} autoComplete="off" /></Field>
    </FormDialog>
  );
}

export function NewLinkButtonDialog({ clientId, pages }: { clientId: string; pages: PageOption[] }) {
  const active = pages.filter((p) => p.active);
  const [pageId, setPageId] = useState(active[0]?.id ?? "");
  const [label, setLabel] = useState("");
  const [destinationUrl, setDestinationUrl] = useState("");
  const [origin, setOrigin] = useState("");
  const [utmSource, setUtmSource] = useState("");
  const [utmMedium, setUtmMedium] = useState("");
  const [utmCampaign, setUtmCampaign] = useState("");
  const d = useDialogAction("Botão cadastrado.", () => { setLabel(""); setDestinationUrl(""); setOrigin(""); setUtmSource(""); setUtmMedium(""); setUtmCampaign(""); });
  return (
    <FormDialog
      open={d.open}
      onOpenChange={d.setOpen}
      trigger={<Button variant="outline"><Plus aria-hidden="true" /> Novo botão</Button>}
      title="Novo botão"
      description="Um botão da página de links, com o destino e, se houver, os parâmetros UTM usados no endereço."
      submitLabel="Cadastrar botão"
      submitting={d.busy}
      formError={d.error}
      wide
      onSubmit={(e) => void d.run(e, () => api.createLinkButton(clientId, { pageId, label, destinationUrl, origin: nz(origin), utmSource: nz(utmSource), utmMedium: nz(utmMedium), utmCampaign: nz(utmCampaign) }))}
    >
      <Field id="lb-page" label="Página">
        <NativeSelect id="lb-page" value={pageId} onChange={(e) => setPageId(e.target.value)}>
          {active.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
        </NativeSelect>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="lb-label" label="Nome do botão"><Input id="lb-label" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} autoComplete="off" /></Field>
        <Field id="lb-origin" label="Origem do tráfego (opcional)" hint="Por exemplo, bio do Instagram."><Input id="lb-origin" value={origin} onChange={(e) => setOrigin(e.target.value)} maxLength={80} autoComplete="off" /></Field>
      </div>
      <Field id="lb-dest" label="Destino do botão"><Input id="lb-dest" inputMode="url" value={destinationUrl} onChange={(e) => setDestinationUrl(e.target.value)} autoComplete="off" /></Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="lb-us" label="utm_source"><Input id="lb-us" value={utmSource} onChange={(e) => setUtmSource(e.target.value)} maxLength={60} autoComplete="off" /></Field>
        <Field id="lb-um" label="utm_medium"><Input id="lb-um" value={utmMedium} onChange={(e) => setUtmMedium(e.target.value)} maxLength={60} autoComplete="off" /></Field>
        <Field id="lb-uc" label="utm_campaign"><Input id="lb-uc" value={utmCampaign} onChange={(e) => setUtmCampaign(e.target.value)} maxLength={60} autoComplete="off" /></Field>
      </div>
    </FormDialog>
  );
}

export function RecordLinkMetricDialog({ clientId, pages }: { clientId: string; pages: PageOption[] }) {
  const active = pages.filter((p) => p.active);
  const [pageId, setPageId] = useState(active[0]?.id ?? "");
  const [buttonId, setButtonId] = useState("");
  const [metricKey, setMetricKey] = useState<"VISITAS" | "CLIQUES">("VISITAS");
  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [value, setValue] = useState("");
  const [source, setSource] = useState("");
  const [evidenceUrl, setEvidenceUrl] = useState("");
  const [note, setNote] = useState("");
  const buttons = (pages.find((p) => p.id === pageId)?.buttons ?? []).filter((b) => b.active);
  const d = useDialogAction("Número registrado como rascunho.", () => { setValue(""); setNote(""); setEvidenceUrl(""); });
  return (
    <FormDialog
      open={d.open}
      onOpenChange={d.setOpen}
      trigger={<Button><Plus aria-hidden="true" /> Registrar número</Button>}
      title="Registrar número de links"
      description="Nasce como rascunho: o cliente só vê depois que o administrador publicar. Se já existir um valor para o mesmo período, este vira uma nova revisão e o anterior fica guardado. Se o número não existe, não registre nada: o sistema mostra “não informado”, nunca zero."
      submitLabel="Registrar"
      submitting={d.busy}
      formError={d.error}
      wide
      onSubmit={(e) => {
        const n = Number(value.replace(/\./g, ""));
        if (value.trim() === "" || !Number.isInteger(n)) {
          e.preventDefault();
          d.setError("Informe o valor como número inteiro.");
          return;
        }
        void d.run(e, () => api.recordLinkMetric(clientId, { pageId, buttonId: metricKey === "CLIQUES" && buttonId ? buttonId : null, metricKey, periodStart, periodEnd, value: n, source, evidenceUrl: nz(evidenceUrl), note: nz(note) }));
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="lm-page" label="Página">
          <NativeSelect id="lm-page" value={pageId} onChange={(e) => { setPageId(e.target.value); setButtonId(""); }}>
            {active.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
          </NativeSelect>
        </Field>
        <Field id="lm-metric" label="Número">
          <NativeSelect id="lm-metric" value={metricKey} onChange={(e) => { setMetricKey(e.target.value as "VISITAS" | "CLIQUES"); setButtonId(""); }}>
            <option value="VISITAS">Visitas à página</option>
            <option value="CLIQUES">Cliques</option>
          </NativeSelect>
        </Field>
      </div>
      {metricKey === "CLIQUES" ? (
        <Field id="lm-button" label="Botão" hint="Deixe em “página inteira” para o total de cliques da página.">
          <NativeSelect id="lm-button" value={buttonId} onChange={(e) => setButtonId(e.target.value)}>
            <option value="">(página inteira)</option>
            {buttons.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
          </NativeSelect>
        </Field>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="lm-start" label="Início do período"><Input id="lm-start" type="date" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} /></Field>
        <Field id="lm-end" label="Fim do período"><Input id="lm-end" type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} /></Field>
        <Field id="lm-value" label="Valor"><Input id="lm-value" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" /></Field>
      </div>
      <Field id="lm-source" label="Fonte" hint="De onde veio o número. Por exemplo, painel da ferramenta de links ou Google Analytics."><Input id="lm-source" value={source} onChange={(e) => setSource(e.target.value)} maxLength={80} autoComplete="off" /></Field>
      <Field id="lm-evid" label="Link da evidência (opcional)"><Input id="lm-evid" inputMode="url" value={evidenceUrl} onChange={(e) => setEvidenceUrl(e.target.value)} autoComplete="off" /></Field>
      <Field id="lm-note" label="Observação (opcional)"><Textarea id="lm-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} /></Field>
    </FormDialog>
  );
}

export function PublishLinksDialog({ clientId, pending }: { clientId: string; pending: number }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const d = useDialogAction("Números de links publicados para o cliente.", () => { setFrom(""); setTo(""); });
  return (
    <FormDialog
      open={d.open}
      onOpenChange={d.setOpen}
      trigger={<Button variant="secondary" disabled={pending === 0}>Publicar para o cliente ({pending})</Button>}
      title="Publicar números de links"
      description="Publica os rascunhos cujo período termina entre as duas datas. Depois de publicado o cliente passa a ver, e o valor publicado nunca muda (uma correção vira nova revisão)."
      submitLabel="Publicar"
      submitting={d.busy}
      formError={d.error}
      onSubmit={(e) => void d.run(e, () => api.publishLinkMetrics(clientId, { from, to }))}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="pl-from" label="Períodos que terminam a partir de"><Input id="pl-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field id="pl-to" label="até"><Input id="pl-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
    </FormDialog>
  );
}

export function ToggleLinkActiveButton({ clientId, kind, id, active, label }: { clientId: string; kind: "page" | "button"; id: string; active: boolean; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function toggle() {
    setBusy(true);
    try {
      await api.setLinkActive(clientId, { kind, id, active: !active });
      toast.success(active ? "Desativado." : "Reativado.");
      router.refresh();
    } catch (err) {
      toast.error(describe(err, "Não foi possível alterar agora."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Button type="button" variant="ghost" size="sm" onClick={() => void toggle()} disabled={busy} aria-label={`${active ? "Desativar" : "Reativar"} ${label}`}>
      {active ? "Desativar" : "Reativar"}
    </Button>
  );
}
