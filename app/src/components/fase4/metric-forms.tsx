"use client";

import { Pencil, Plus, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Field } from "@/components/app/field";
import { FormDialog } from "@/components/app/form-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, api, type MetricImportPreview } from "@/lib/api/client";
import { formatDay } from "@/lib/labels";
import { parseCsv } from "@/server/domain/metric-csv";
import { METRIC_CATALOG, ORIGIN_LABEL, type MetricOrigin } from "@/server/domain/metrics";

// Formularios de indicadores (agencia). Campos simples e controlados: quem decide e o servidor (strictObject, regras do
// servico, gatilhos do banco); o erro volta escrito no proprio formulario. A importacao mostra a previa antes de gravar.

const NETWORKS = [
  ["INSTAGRAM", "Instagram"],
  ["FACEBOOK", "Facebook"],
  ["TIKTOK", "TikTok"],
  ["YOUTUBE", "YouTube"],
  ["LINKEDIN", "LinkedIn"],
  ["SITE", "Site"],
  ["OUTRA", "Outra"],
] as const;
const ORIGINS = Object.entries(ORIGIN_LABEL) as [MetricOrigin, string][];
const metricLabel = (key: string) => METRIC_CATALOG.find((m) => m.key === key)?.label ?? key;

/** Mensagem do erro da API: quando o servidor aponta campos (422), mostra o que ele escreveu em vez do aviso generico. */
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
  return { open, setOpen: (o: boolean) => { setOpen(o); if (!o) setError(null); }, busy, error, run, setError, setBusy, router };
}

export interface AccountOption {
  id: string;
  label: string;
  active: boolean;
}

export function NewAccountDialog({ clientId }: { clientId: string }) {
  const [network, setNetwork] = useState("INSTAGRAM");
  const [handle, setHandle] = useState("");
  const d = useDialogAction("Canal cadastrado.", () => setHandle(""));
  return (
    <FormDialog
      open={d.open}
      onOpenChange={d.setOpen}
      trigger={<Button variant="outline"><Plus aria-hidden="true" /> Novo canal</Button>}
      title="Novo canal"
      description="Rede social ou site do cliente de onde vêm os números."
      submitLabel="Cadastrar canal"
      submitting={d.busy}
      formError={d.error}
      onSubmit={(e) => void d.run(e, () => api.createMetricAccount(clientId, { network, handle }))}
    >
      <Field id="ac-net" label="Rede">
        <NativeSelect id="ac-net" value={network} onChange={(e) => setNetwork(e.target.value)}>
          {NETWORKS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </NativeSelect>
      </Field>
      <Field id="ac-handle" label="Nome do canal" hint="Por exemplo, @nomedaconta.">
        <Input id="ac-handle" value={handle} onChange={(e) => setHandle(e.target.value)} maxLength={80} autoComplete="off" />
      </Field>
    </FormDialog>
  );
}

export function RecordMetricDialog({ clientId, accounts }: { clientId: string; accounts: AccountOption[] }) {
  const active = accounts.filter((a) => a.active);
  const [accountId, setAccountId] = useState(active[0]?.id ?? "");
  const [metricKey, setMetricKey] = useState("VISUALIZACOES");
  const [origin, setOrigin] = useState<MetricOrigin>("NAO_INFORMADO");
  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [value, setValue] = useState("");
  const [source, setSource] = useState("");
  const [evidenceUrl, setEvidenceUrl] = useState("");
  const [note, setNote] = useState("");
  const def = METRIC_CATALOG.find((m) => m.key === metricKey)!;
  const snapshot = def.kind === "SNAPSHOT";
  const d = useDialogAction("Indicador registrado como rascunho.", () => { setValue(""); setNote(""); setEvidenceUrl(""); });
  return (
    <FormDialog
      open={d.open}
      onOpenChange={d.setOpen}
      trigger={<Button><Plus aria-hidden="true" /> Registrar número</Button>}
      title="Registrar número"
      description="Nasce como rascunho: o cliente só vê depois que o administrador publicar. Se já existir um valor para o mesmo período, este vira uma nova revisão e o anterior fica guardado."
      submitLabel="Registrar"
      submitting={d.busy}
      formError={d.error}
      wide
      onSubmit={(e) => {
        const n = Number(value.replace(/\./g, "").replace(",", "."));
        if (value.trim() === "" || !Number.isFinite(n)) {
          e.preventDefault();
          d.setError("Informe o valor como número. Se o dado não existe, não registre nada: o sistema mostra “não informado”.");
          return;
        }
        void d.run(e, () => api.recordMetric(clientId, { accountId, metricKey, origin, periodStart, periodEnd: snapshot ? periodStart : periodEnd, value: n, source, evidenceUrl: evidenceUrl.trim() || null, note: note.trim() || null }));
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="rm-acc" label="Canal">
          <NativeSelect id="rm-acc" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {active.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </NativeSelect>
        </Field>
        <Field id="rm-metric" label="Métrica" hint={def.definition}>
          <NativeSelect id="rm-metric" value={metricKey} onChange={(e) => setMetricKey(e.target.value)}>
            {METRIC_CATALOG.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
          </NativeSelect>
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="rm-start" label={snapshot ? "Dia da coleta" : "Início do período"}><Input id="rm-start" type="date" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} /></Field>
        {snapshot ? null : <Field id="rm-end" label="Fim do período"><Input id="rm-end" type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} /></Field>}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="rm-value" label={def.unit === "PERCENTUAL" ? "Valor (%)" : "Valor"}><Input id="rm-value" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" /></Field>
        <Field id="rm-origin" label="Origem" hint="Orgânico ou pago, quando a fonte separa.">
          <NativeSelect id="rm-origin" value={origin} onChange={(e) => setOrigin(e.target.value as MetricOrigin)}>
            {ORIGINS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </NativeSelect>
        </Field>
      </div>
      <Field id="rm-source" label="Fonte" hint="De onde veio o número. Por exemplo, Instagram Insights ou Meta Business Suite.">
        <Input id="rm-source" value={source} onChange={(e) => setSource(e.target.value)} maxLength={80} autoComplete="off" />
      </Field>
      <Field id="rm-evid" label="Link da evidência (opcional)" hint="Endereço https de um print ou relatório guardado.">
        <Input id="rm-evid" inputMode="url" value={evidenceUrl} onChange={(e) => setEvidenceUrl(e.target.value)} autoComplete="off" />
      </Field>
      <Field id="rm-note" label="Observação (opcional)"><Textarea id="rm-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} /></Field>
    </FormDialog>
  );
}

// ---------- atualizar um numero ----------

export interface UpdatableMetric {
  accountId: string;
  metricKey: string;
  origin: MetricOrigin;
  periodStart: string;
  periodEnd: string;
  value: number;
  source: string;
  evidenceUrl: string | null;
}

/** Valor novo no mesmo periodo vira revisao (o anterior fica no historico); em foto de um dia, outra data e outro ponto. */
export function UpdateMetricDialog({ clientId, rowId, label, row, canPublish }: { clientId: string; rowId: string; label: string; row: UpdatableMetric; canPublish: boolean }) {
  const def = METRIC_CATALOG.find((m) => m.key === row.metricKey);
  const snapshot = def?.kind === "SNAPSHOT";
  const [value, setValue] = useState(String(row.value).replace(".", ","));
  const [dayOn, setDayOn] = useState(row.periodStart);
  const [publish, setPublish] = useState(false);
  const d = useDialogAction("Número atualizado.", () => setPublish(false));
  return (
    <FormDialog
      open={d.open}
      onOpenChange={(o) => {
        if (o) {
          setValue(String(row.value).replace(".", ","));
          setDayOn(row.periodStart);
          setPublish(false);
        }
        d.setOpen(o);
      }}
      trigger={<Button variant="outline" size="sm"><Pencil aria-hidden="true" /> Atualizar<span className="sr-only"> {label}</span></Button>}
      title="Atualizar número"
      description={`${label}. O valor anterior continua guardado no histórico.`}
      submitLabel="Salvar"
      submitting={d.busy}
      formError={d.error}
      onSubmit={(e) => {
        const n = Number(value.replace(/\./g, "").replace(",", "."));
        if (value.trim() === "" || !Number.isFinite(n)) {
          e.preventDefault();
          d.setError("Informe o valor como número.");
          return;
        }
        const periodStart = snapshot ? dayOn : row.periodStart;
        const periodEnd = snapshot ? dayOn : row.periodEnd;
        void d.run(e, () => api.recordMetric(clientId, { accountId: row.accountId, metricKey: row.metricKey, origin: row.origin, periodStart, periodEnd, value: n, source: row.source, evidenceUrl: row.evidenceUrl, note: null, ...(publish ? { publish: true } : {}) }));
      }}
    >
      <Field id={`up-value-${rowId}`} label={def?.unit === "PERCENTUAL" ? "Valor novo (%)" : "Valor novo"}>
        <Input id={`up-value-${rowId}`} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" />
      </Field>
      {snapshot ? (
        <Field id={`up-day-${rowId}`} label="Dia da coleta" hint="Mudar o dia cria um novo ponto e mantém o anterior.">
          <Input id={`up-day-${rowId}`} type="date" value={dayOn} onChange={(e) => setDayOn(e.target.value)} />
        </Field>
      ) : null}
      {canPublish ? (
        <div className="flex items-start gap-3">
          <input id={`up-pub-${rowId}`} type="checkbox" className="mt-1 size-5 accent-[var(--primary)]" checked={publish} onChange={(e) => setPublish(e.target.checked)} />
          <label htmlFor={`up-pub-${rowId}`} className="text-sm">Publicar para o cliente agora (só este número)</label>
        </div>
      ) : null}
    </FormDialog>
  );
}

// ---------- importacao CSV ----------

const guess = (headers: string[], words: string[]) => headers.find((h) => words.some((w) => h.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").includes(w))) ?? "";

export function ImportMetricsDialog({ clientId, accounts, canConfirm }: { clientId: string; accounts: AccountOption[]; canConfirm: boolean }) {
  const active = accounts.filter((a) => a.active);
  const [accountId, setAccountId] = useState(active[0]?.id ?? "");
  const [source, setSource] = useState("Instagram Insights");
  const [origin, setOrigin] = useState<MetricOrigin>("NAO_INFORMADO");
  const [fileName, setFileName] = useState("");
  const [csv, setCsv] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [metricCol, setMetricCol] = useState("");
  const [fixedMetric, setFixedMetric] = useState("VISUALIZACOES");
  const [startCol, setStartCol] = useState("");
  const [endCol, setEndCol] = useState("");
  const [valueCol, setValueCol] = useState("");
  const [preview, setPreview] = useState<MetricImportPreview | null>(null);
  const d = useDialogAction("Importação concluída. Os números estão como rascunho.", () => { setPreview(null); setCsv(""); setFileName(""); setHeaders([]); });

  async function onFile(file: File | undefined) {
    setPreview(null);
    d.setError(null);
    if (!file) return;
    if (file.size > 1024 * 1024) return d.setError("O arquivo é grande demais (máximo 1 MB).");
    const text = await file.text();
    const parsed = parseCsv(text);
    if (!parsed.ok) return d.setError(parsed.error);
    setCsv(text);
    setFileName(file.name);
    setHeaders(parsed.headers);
    setMetricCol(guess(parsed.headers, ["metric", "indicador"]));
    setStartCol(guess(parsed.headers, ["inicio", "start", "data", "date"]));
    setEndCol(guess(parsed.headers, ["fim", "end", "termino"]));
    setValueCol(guess(parsed.headers, ["valor", "value", "total"]));
  }

  const body = () => ({
    accountId,
    source,
    fileName,
    csv,
    origin,
    mapping: { metric: metricCol || null, fixedMetric: metricCol ? null : fixedMetric, periodStart: startCol, periodEnd: endCol || null, value: valueCol },
  });

  async function doPreview(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!csv) return d.setError("Escolha o arquivo CSV.");
    d.setBusy(true);
    d.setError(null);
    try {
      setPreview(await api.previewMetricImport(clientId, body()));
    } catch (err) {
      setPreview(null);
      d.setError(describe(err, "Não foi possível ler o arquivo."));
    } finally {
      d.setBusy(false);
    }
  }

  async function confirm() {
    d.setBusy(true);
    d.setError(null);
    try {
      const r = await api.confirmMetricImport(clientId, body());
      toast.success(`Importado: ${r.created} novos, ${r.revised} revisados, ${r.unchanged} iguais.`);
      d.setOpen(false);
      setPreview(null);
      setCsv("");
      setHeaders([]);
      d.router.refresh();
    } catch (err) {
      d.setError(describe(err, "Não foi possível importar."));
    } finally {
      d.setBusy(false);
    }
  }

  const blocked = !preview || preview.errors.length > 0 || preview.alreadyImported || preview.counts.novo + preview.counts.revisao + preview.counts.igual === 0;
  return (
    <FormDialog
      open={d.open}
      onOpenChange={d.setOpen}
      trigger={<Button variant="outline"><Upload aria-hidden="true" /> Importar CSV</Button>}
      title="Importar CSV"
      description="Escolha o arquivo e diga qual coluna é qual. Você vê a prévia antes de gravar. Célula vazia vira “não informado”, nunca zero."
      submitLabel="Ver prévia"
      busyLabel="Lendo..."
      submitting={d.busy}
      formError={d.error}
      onSubmit={(e) => void doPreview(e)}
      wide
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="im-acc" label="Canal">
          <NativeSelect id="im-acc" value={accountId} onChange={(e) => { setAccountId(e.target.value); setPreview(null); }}>
            {active.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </NativeSelect>
        </Field>
        <Field id="im-source" label="Fonte do arquivo"><Input id="im-source" value={source} onChange={(e) => { setSource(e.target.value); setPreview(null); }} maxLength={80} /></Field>
      </div>
      <Field id="im-origin" label="Origem dos números">
        <NativeSelect id="im-origin" value={origin} onChange={(e) => { setOrigin(e.target.value as MetricOrigin); setPreview(null); }}>
          {ORIGINS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </NativeSelect>
      </Field>
      <Field id="im-file" label="Arquivo CSV" hint="Até 1 MB. Aceita vírgula, ponto e vírgula ou tabulação; datas AAAA-MM-DD ou DD/MM/AAAA.">
        <Input id="im-file" type="file" accept=".csv,text/csv" onChange={(e) => void onFile(e.target.files?.[0])} />
      </Field>
      {headers.length > 0 ? (
        <fieldset className="grid gap-4 rounded-md border p-3 sm:grid-cols-2">
          <legend className="px-1 text-sm font-medium">Quais colunas usar</legend>
          <Field id="im-mcol" label="Coluna da métrica" hint="Se o arquivo tem uma métrica só, deixe em branco e escolha abaixo.">
            <NativeSelect id="im-mcol" value={metricCol} onChange={(e) => { setMetricCol(e.target.value); setPreview(null); }}>
              <option value="">(uma métrica só)</option>
              {headers.map((h) => <option key={h} value={h}>{h}</option>)}
            </NativeSelect>
          </Field>
          {metricCol ? null : (
            <Field id="im-fixed" label="Métrica do arquivo">
              <NativeSelect id="im-fixed" value={fixedMetric} onChange={(e) => { setFixedMetric(e.target.value); setPreview(null); }}>
                {METRIC_CATALOG.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
              </NativeSelect>
            </Field>
          )}
          <Field id="im-scol" label="Coluna do início">
            <NativeSelect id="im-scol" value={startCol} onChange={(e) => { setStartCol(e.target.value); setPreview(null); }}>
              <option value="">Escolha</option>
              {headers.map((h) => <option key={h} value={h}>{h}</option>)}
            </NativeSelect>
          </Field>
          <Field id="im-ecol" label="Coluna do fim" hint="Em branco: o período é um dia só (como seguidores).">
            <NativeSelect id="im-ecol" value={endCol} onChange={(e) => { setEndCol(e.target.value); setPreview(null); }}>
              <option value="">(um dia só)</option>
              {headers.map((h) => <option key={h} value={h}>{h}</option>)}
            </NativeSelect>
          </Field>
          <Field id="im-vcol" label="Coluna do valor">
            <NativeSelect id="im-vcol" value={valueCol} onChange={(e) => { setValueCol(e.target.value); setPreview(null); }}>
              <option value="">Escolha</option>
              {headers.map((h) => <option key={h} value={h}>{h}</option>)}
            </NativeSelect>
          </Field>
        </fieldset>
      ) : null}
      {preview ? (
        <section aria-label="Prévia da importação" className="flex flex-col gap-3 rounded-md border bg-muted p-3 text-sm">
          <p>
            <strong>{preview.read}</strong> linhas lidas: <strong>{preview.counts.novo}</strong> novas, <strong>{preview.counts.revisao}</strong> com valor diferente (viram revisão), <strong>{preview.counts.igual}</strong> iguais ao que já existe
            {preview.absent > 0 ? `, ${preview.absent} sem valor (ficam “não informado”)` : ""}
            {preview.duplicates > 0 ? `, ${preview.duplicates} repetidas no arquivo (vale a primeira)` : ""}.
          </p>
          {preview.alreadyImported ? <p role="alert" className="font-medium text-destructive">Este arquivo já foi importado para este canal.</p> : null}
          {preview.errors.length > 0 ? (
            <div role="alert">
              <p className="font-medium text-destructive">{preview.errors.length} linha(s) com erro. Corrija o arquivo e envie de novo; nada é gravado enquanto houver erro.</p>
              <ul className="mt-1 list-disc pl-5">
                {preview.errors.slice(0, 10).map((er) => <li key={er.line}>Linha {er.line}: {er.message}</li>)}
              </ul>
            </div>
          ) : null}
          {preview.sample.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Primeiras linhas da prévia</caption>
                <thead>
                  <tr><th className="pr-3">Linha</th><th className="pr-3">Métrica</th><th className="pr-3">Período</th><th className="pr-3">Valor</th><th>Situação</th></tr>
                </thead>
                <tbody>
                  {preview.sample.slice(0, 10).map((r) => (
                    <tr key={r.line}>
                      <td className="pr-3">{r.line}</td>
                      <td className="pr-3">{metricLabel(r.metricKey)}</td>
                      <td className="pr-3">{formatDay(r.periodStart)}{r.periodEnd !== r.periodStart ? ` a ${formatDay(r.periodEnd)}` : ""}</td>
                      <td className="pr-3">{r.value.toLocaleString("pt-BR")}</td>
                      <td>{r.status === "CRIADO" ? "Novo" : r.status === "REVISADO" ? `Revisão (era ${r.previous?.toLocaleString("pt-BR")})` : "Igual"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {canConfirm ? (
            <div>
              <Button type="button" onClick={() => void confirm()} disabled={blocked || d.busy}>Confirmar importação</Button>
            </div>
          ) : (
            <p className="text-muted-foreground">Só o administrador confirma a importação. Peça a ele para enviar este mesmo arquivo.</p>
          )}
        </section>
      ) : null}
    </FormDialog>
  );
}

export function PublishMetricsDialog({ clientId, pending }: { clientId: string; pending: number }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const d = useDialogAction("Indicadores publicados para o cliente.", () => { setFrom(""); setTo(""); });
  return (
    <FormDialog
      open={d.open}
      onOpenChange={d.setOpen}
      trigger={<Button variant="secondary" disabled={pending === 0}>Publicar para o cliente ({pending})</Button>}
      title="Publicar indicadores"
      description="Publica os rascunhos cujo período termina entre as duas datas. Depois de publicado o cliente passa a ver, e o valor publicado nunca muda (uma correção vira nova revisão)."
      submitLabel="Publicar"
      submitting={d.busy}
      formError={d.error}
      onSubmit={(e) => void d.run(e, () => api.publishMetrics(clientId, { from, to }))}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="pm-from" label="Períodos que terminam a partir de"><Input id="pm-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field id="pm-to" label="até"><Input id="pm-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
    </FormDialog>
  );
}
