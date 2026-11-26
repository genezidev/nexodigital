"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { ConfirmAction } from "@/components/app/confirm-action";
import { Field, FormError, describedBy } from "@/components/app/field";
import { FormDialog } from "@/components/app/form-dialog";
import { applyApiError } from "@/components/app/form-utils";
import { ReasonDialog } from "@/components/app/reason-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, api } from "@/lib/api/client";
import { parseMoneyToCents } from "@/lib/forms-fase2";
import { formatCents } from "@/lib/formatting/money";
import { PAYMENT_METHOD_LABEL } from "@/lib/labels";

// Formularios do financeiro (agencia). Os campos do navegador sao TEXTO; aqui viram centavos e data antes de ir para
// a API. Quem decide e o servidor (strictObject + regras do servico + gatilhos do banco).

const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(16).slice(2)}`);
const centsToText = (cents: number) => (cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const todayLocal = () => new Date().toLocaleDateString("en-CA");

const moneyField = z
  .string()
  .trim()
  .min(1, "Informe o valor.")
  .transform((v, ctx) => {
    const cents = parseMoneyToCents(v);
    if (cents === null || cents < 1 || cents > 100_000_000) ctx.addIssue({ code: "custom", message: "Valor inválido. Exemplo: 1.200,00" });
    return cents ?? 0;
  });
const dayField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data.");
const optLink = z.string().trim().max(2048, "O link é longo demais.");
const optNote = (n: number) => z.string().trim().max(n, `Máximo de ${n} caracteres.`);

// ---------- nova cobranca avulsa ----------

const invoiceForm = z.object({
  description: z.string().trim().min(1, "Informe a descrição.").max(200, "Máximo de 200 caracteres."),
  amount: moneyField,
  dueOn: dayField,
  month: z.string().regex(/^\d{4}-\d{2}$/, "Informe a competência."),
  boletoUrl: optLink,
  pixEnabled: z.boolean(),
  sharedNote: optNote(1000),
  internalNote: optNote(2000),
});
type InvoiceIn = z.input<typeof invoiceForm>;
type InvoiceOut = z.output<typeof invoiceForm>;
const INVOICE_FIELDS = { description: "description", amountCents: "amount", dueOn: "dueOn", boletoUrl: "boletoUrl", sharedNote: "sharedNote", internalNote: "internalNote" } as const;

export function NewInvoiceDialog({ clientId }: { clientId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [idemKey, setIdemKey] = useState(newKey);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<InvoiceIn, unknown, InvoiceOut>({
    resolver: zodResolver(invoiceForm) as never,
    defaultValues: { description: "", amount: "", dueOn: "", month: todayLocal().slice(0, 7), boletoUrl: "", pixEnabled: true, sharedNote: "", internalNote: "" },
  });

  async function onSubmit(v: InvoiceOut) {
    setFormError(null);
    const [year, month] = v.month.split("-").map(Number);
    try {
      await api.createInvoice(clientId, {
        kind: "AVULSA",
        competenceYear: year,
        competenceMonth: month,
        description: v.description,
        amountCents: v.amount,
        dueOn: v.dueOn,
        boletoUrl: v.boletoUrl || null,
        pixEnabled: v.pixEnabled,
        sharedNote: v.sharedNote || null,
        internalNote: v.internalNote || null,
        idempotencyKey: idemKey,
      });
      toast.success("Cobrança criada como rascunho. Revise e emita quando estiver pronta.");
      setOpen(false);
      reset();
      setIdemKey(newKey());
      router.refresh();
    } catch (error) {
      applyApiError<InvoiceIn>(error, { setError, fieldMap: INVOICE_FIELDS, setFormError, fallback: "Não foi possível criar a cobrança. Tente novamente." });
    }
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setFormError(null);
          reset();
        }
      }}
      trigger={
        <Button>
          <Plus aria-hidden="true" /> Nova cobrança
        </Button>
      }
      title="Nova cobrança"
      description="Nasce como rascunho: o cliente só vê depois que você emitir."
      submitLabel="Criar rascunho"
      submitting={isSubmitting}
      formError={formError}
      onSubmit={handleSubmit(onSubmit)}
      wide
    >
      <Field id="inv-description" label="Descrição" error={errors.description?.message}>
        <Input id="inv-description" autoComplete="off" aria-invalid={errors.description ? true : undefined} {...register("description")} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="inv-amount" label="Valor (R$)" error={errors.amount?.message} hint="Exemplo: 1.200,00">
          <Input id="inv-amount" inputMode="decimal" autoComplete="off" aria-invalid={errors.amount ? true : undefined} {...register("amount")} />
        </Field>
        <Field id="inv-due" label="Vencimento" error={errors.dueOn?.message}>
          <Input id="inv-due" type="date" aria-invalid={errors.dueOn ? true : undefined} {...register("dueOn")} />
        </Field>
        <Field id="inv-month" label="Competência" error={errors.month?.message}>
          <Input id="inv-month" type="month" aria-invalid={errors.month ? true : undefined} {...register("month")} />
        </Field>
      </div>
      <Field id="inv-boleto" label="Link do boleto (opcional)" error={errors.boletoUrl?.message} hint="Endereço https emitido por você no banco ou provedor. O sistema não gera boleto.">
        <Input id="inv-boleto" inputMode="url" autoComplete="off" aria-invalid={errors.boletoUrl ? true : undefined} aria-describedby={describedBy("inv-boleto", errors.boletoUrl?.message, "x")} {...register("boletoUrl")} />
      </Field>
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input type="checkbox" className="size-5 accent-[var(--primary)]" {...register("pixEnabled")} />
        Oferecer pagamento por PIX (usa a chave das Configurações)
      </label>
      <Field id="inv-shared" label="Observação para o cliente (opcional)" error={errors.sharedNote?.message}>
        <Textarea id="inv-shared" rows={2} {...register("sharedNote")} />
      </Field>
      <Field id="inv-internal" label="Observação interna (o cliente nunca vê)" error={errors.internalNote?.message}>
        <Textarea id="inv-internal" rows={2} {...register("internalNote")} />
      </Field>
    </FormDialog>
  );
}

// ---------- cobranca do mes: previa e confirmacao ----------

type SubOption = { id: string; planName: string };

export function MonthlyInvoiceDialog({ clientId, subscriptions }: { clientId: string; subscriptions: SubOption[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const now = new Date();
  const [subId, setSubId] = useState(subscriptions[0]?.id ?? "");
  const [month, setMonth] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`);
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof api.monthlyPreview>> | null>(null);
  const [busy, setBusy] = useState<"preview" | "create" | null>(null);
  const [error, setError] = useState<string | null>(null);

  function reset() {
    setPreview(null);
    setError(null);
  }
  async function loadPreview() {
    setBusy("preview");
    setError(null);
    try {
      const [y, m] = month.split("-").map(Number);
      setPreview(await api.monthlyPreview(clientId, subId, y, m));
    } catch (e) {
      setPreview(null);
      setError(e instanceof ApiError ? e.message : "Não foi possível montar a prévia.");
    } finally {
      setBusy(null);
    }
  }
  async function create() {
    setBusy("create");
    setError(null);
    try {
      const [y, m] = month.split("-").map(Number);
      await api.createMonthly(clientId, { subscriptionId: subId, year: y, month: m });
      toast.success("Mensalidade criada como rascunho. Revise e emita.");
      setOpen(false);
      reset();
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Não foi possível criar a mensalidade.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
      trigger={<Button variant="outline">Gerar cobrança do mês</Button>}
      title="Gerar cobrança do mês"
      description="Mostra uma prévia com o valor e o vencimento da assinatura. Só cria depois que você confirmar."
      submitLabel={preview ? "Criar mensalidade (rascunho)" : "Ver prévia"}
      busyLabel="Aguarde…"
      submitting={busy !== null}
      formError={error}
      onSubmit={(e) => {
        e.preventDefault();
        void (preview && !preview.alreadyExists ? create() : loadPreview());
      }}
    >
      {subscriptions.length === 0 ? (
        <p className="text-sm text-muted-foreground">Este cliente não tem assinatura ativa. Crie uma assinatura primeiro.</p>
      ) : (
        <>
          <Field id="mo-sub" label="Assinatura">
            <NativeSelect id="mo-sub" value={subId} onChange={(e) => { setSubId(e.target.value); setPreview(null); }}>
              {subscriptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.planName}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="mo-month" label="Competência">
            <Input id="mo-month" type="month" value={month} onChange={(e) => { setMonth(e.target.value); setPreview(null); }} />
          </Field>
          {preview ? (
            <dl className="grid gap-2 rounded-md border bg-muted p-3 text-sm" aria-live="polite">
              <div><dt className="text-muted-foreground">Descrição</dt><dd className="font-medium">{preview.description}</dd></div>
              <div><dt className="text-muted-foreground">Valor</dt><dd className="font-medium">{formatCents(preview.amountCents)}</dd></div>
              <div><dt className="text-muted-foreground">Vencimento</dt><dd className="font-medium">{preview.dueOn.split("-").reverse().join("/")}</dd></div>
              {preview.alreadyExists ? <p className="font-medium text-destructive">Já existe uma mensalidade desta assinatura nesta competência.</p> : null}
            </dl>
          ) : null}
        </>
      )}
    </FormDialog>
  );
}

// ---------- editar cobranca ----------

const editForm = z.object({
  description: z.string().trim().min(1, "Informe a descrição.").max(200),
  amount: moneyField,
  dueOn: dayField,
  boletoUrl: optLink,
  pixEnabled: z.boolean(),
  sharedNote: optNote(1000),
  internalNote: optNote(2000),
});
type EditIn = z.input<typeof editForm>;
type EditOut = z.output<typeof editForm>;

export function EditInvoiceDialog({
  clientId,
  invoice,
  internalNote,
}: {
  clientId: string;
  invoice: { id: string; description: string; amountCents: number; dueOn: string; boletoUrl: string | null; pixEnabled: boolean; sharedNote: string | null; storedStatus: string };
  internalNote: string | null;
}) {
  const router = useRouter();
  const draft = invoice.storedStatus === "RASCUNHO";
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<EditIn, unknown, EditOut>({
    resolver: zodResolver(editForm) as never,
    defaultValues: { description: invoice.description, amount: centsToText(invoice.amountCents), dueOn: invoice.dueOn, boletoUrl: invoice.boletoUrl ?? "", pixEnabled: invoice.pixEnabled, sharedNote: invoice.sharedNote ?? "", internalNote: internalNote ?? "" },
  });

  async function onSubmit(v: EditOut) {
    setFormError(null);
    try {
      await api.editInvoice(clientId, invoice.id, {
        ...(draft ? { description: v.description, amountCents: v.amount } : {}),
        dueOn: v.dueOn,
        boletoUrl: v.boletoUrl || null,
        pixEnabled: v.pixEnabled,
        sharedNote: v.sharedNote || null,
        internalNote: v.internalNote || null,
      });
      toast.success("Cobrança atualizada.");
      setOpen(false);
      router.refresh();
    } catch (error) {
      applyApiError<EditIn>(error, { setError, fieldMap: INVOICE_FIELDS, setFormError, fallback: "Não foi possível salvar. Tente novamente." });
    }
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setFormError(null);
          reset();
        }
      }}
      trigger={<Button variant="outline">Editar</Button>}
      title="Editar cobrança"
      description={draft ? "Rascunho: você pode mudar tudo." : "Depois de emitida, valor, competência e descrição não mudam. Para isso, cancele e crie outra."}
      submitLabel="Salvar"
      submitting={isSubmitting}
      formError={formError}
      onSubmit={handleSubmit(onSubmit)}
      wide
    >
      <Field id="ed-description" label="Descrição" error={errors.description?.message}>
        <Input id="ed-description" disabled={!draft} {...register("description")} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="ed-amount" label="Valor (R$)" error={errors.amount?.message}>
          <Input id="ed-amount" inputMode="decimal" disabled={!draft} {...register("amount")} />
        </Field>
        <Field id="ed-due" label="Vencimento" error={errors.dueOn?.message}>
          <Input id="ed-due" type="date" {...register("dueOn")} />
        </Field>
      </div>
      <Field id="ed-boleto" label="Link do boleto" error={errors.boletoUrl?.message}>
        <Input id="ed-boleto" inputMode="url" {...register("boletoUrl")} />
      </Field>
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input type="checkbox" className="size-5 accent-[var(--primary)]" {...register("pixEnabled")} /> Oferecer pagamento por PIX
      </label>
      <Field id="ed-shared" label="Observação para o cliente" error={errors.sharedNote?.message}>
        <Textarea id="ed-shared" rows={2} {...register("sharedNote")} />
      </Field>
      <Field id="ed-internal" label="Observação interna (o cliente nunca vê)" error={errors.internalNote?.message}>
        <Textarea id="ed-internal" rows={2} {...register("internalNote")} />
      </Field>
    </FormDialog>
  );
}

// ---------- emitir e cancelar ----------

export function IssueInvoiceButton({ clientId, invoiceId, description }: { clientId: string; invoiceId: string; description: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Emitir cobrança</Button>
      <ConfirmAction
        open={open}
        onOpenChange={setOpen}
        title="Emitir esta cobrança?"
        description={`“${description}” passa a aparecer para o dono do cliente, que será avisado no sino. Valor e competência não mudam depois de emitida.`}
        confirmLabel="Emitir cobrança"
        successMessage="Cobrança emitida."
        destructive={false}
        action={() => api.issueInvoice(clientId, invoiceId)}
      />
    </>
  );
}

export function CancelInvoiceButton({ clientId, invoiceId }: { clientId: string; invoiceId: string }) {
  return (
    <ReasonDialog
      trigger={<Button variant="outline">Cancelar cobrança</Button>}
      title="Cancelar esta cobrança?"
      description="A cobrança fica cancelada e visível no histórico; ela não pode ser reaberta. Cobrança com pagamento só se cancela depois de estornar o pagamento."
      fieldLabel="Motivo do cancelamento"
      submitLabel="Cancelar cobrança"
      successMessage="Cobrança cancelada."
      destructive
      run={(reason) => api.cancelInvoice(clientId, invoiceId, reason)}
    />
  );
}

// ---------- registrar pagamento ----------

const paymentForm = z.object({
  amount: moneyField,
  paidOn: dayField,
  method: z.enum(["PIX", "BOLETO", "TRANSFERENCIA", "DINHEIRO", "CARTAO", "OUTRO"]),
  reference: optNote(200),
  evidenceUrl: optLink,
  confirm: z.boolean().refine((v) => v, "Confirme que o dinheiro entrou na conta da agência."),
});
type PayIn = z.input<typeof paymentForm>;
type PayOut = z.output<typeof paymentForm>;

export function PaymentDialog({ clientId, invoiceId, balanceCents }: { clientId: string; invoiceId: string; balanceCents: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [idemKey, setIdemKey] = useState(newKey);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<PayIn, unknown, PayOut>({
    resolver: zodResolver(paymentForm) as never,
    defaultValues: { amount: centsToText(balanceCents), paidOn: todayLocal(), method: "PIX", reference: "", evidenceUrl: "", confirm: false },
  });

  async function onSubmit(v: PayOut) {
    setFormError(null);
    try {
      const r = await api.recordPayment(clientId, invoiceId, { amountCents: v.amount, paidOn: v.paidOn, method: v.method, reference: v.reference || null, evidenceUrl: v.evidenceUrl || null, idempotencyKey: idemKey });
      toast.success(r.receipt ? `Pagamento registrado. Recibo ${r.receipt}.` : "Pagamento registrado.");
      setOpen(false);
      setIdemKey(newKey());
      router.refresh();
    } catch (error) {
      applyApiError<PayIn>(error, { setError, fieldMap: { amountCents: "amount", paidOn: "paidOn", method: "method", reference: "reference", evidenceUrl: "evidenceUrl" }, setFormError, fallback: "Não foi possível registrar o pagamento. Tente novamente." });
    }
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) reset({ amount: centsToText(balanceCents), paidOn: todayLocal(), method: "PIX", reference: "", evidenceUrl: "", confirm: false });
        else setFormError(null);
      }}
      trigger={<Button>Registrar pagamento</Button>}
      title="Registrar pagamento"
      description={`Saldo da cobrança: ${formatCents(balanceCents)}. O pagamento não pode passar do saldo e não pode ser editado depois: um erro se corrige por estorno.`}
      submitLabel="Registrar pagamento"
      submitting={isSubmitting}
      formError={formError}
      onSubmit={handleSubmit(onSubmit)}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="pay-amount" label="Valor recebido (R$)" error={errors.amount?.message}>
          <Input id="pay-amount" inputMode="decimal" autoComplete="off" aria-invalid={errors.amount ? true : undefined} {...register("amount")} />
        </Field>
        <Field id="pay-date" label="Data do pagamento" error={errors.paidOn?.message}>
          <Input id="pay-date" type="date" aria-invalid={errors.paidOn ? true : undefined} {...register("paidOn")} />
        </Field>
      </div>
      <Field id="pay-method" label="Forma de pagamento" error={errors.method?.message}>
        <NativeSelect id="pay-method" {...register("method")}>
          {Object.entries(PAYMENT_METHOD_LABEL).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="pay-ref" label="Referência (opcional)" error={errors.reference?.message} hint="Ex.: código do PIX ou do boleto.">
        <Input id="pay-ref" autoComplete="off" {...register("reference")} />
      </Field>
      <Field id="pay-evidence" label="Link do comprovante (opcional)" error={errors.evidenceUrl?.message}>
        <Input id="pay-evidence" inputMode="url" autoComplete="off" {...register("evidenceUrl")} />
      </Field>
      <div>
        <label className="flex min-h-11 items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[var(--primary)]" aria-invalid={errors.confirm ? true : undefined} {...register("confirm")} />
          Conferi na conta da agência e confirmo que este valor entrou.
        </label>
        {errors.confirm ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {errors.confirm.message}
          </p>
        ) : null}
      </div>
    </FormDialog>
  );
}

export function ReversePaymentButton({ clientId, paymentId, amountCents }: { clientId: string; paymentId: string; amountCents: number }) {
  const [idemKey, setIdemKey] = useState(newKey);
  return (
    <ReasonDialog
      trigger={
        <Button variant="ghost" size="sm">
          Estornar
        </Button>
      }
      title={`Estornar o pagamento de ${formatCents(amountCents)}?`}
      description="O pagamento não é apagado: nasce um estorno ligado a ele, o saldo da cobrança volta e tudo fica no histórico. Cada pagamento só pode ser estornado uma vez."
      fieldLabel="Motivo do estorno"
      submitLabel="Estornar pagamento"
      successMessage="Pagamento estornado."
      destructive
      run={async (reason) => {
        const r = await api.reversePayment(clientId, paymentId, { reason, idempotencyKey: idemKey });
        setIdemKey(newKey());
        return r;
      }}
    />
  );
}

// ---------- configuracoes da agencia (recebedor, documento e PIX) ----------

const settingsForm = z.object({
  legalName: optNote(120),
  document: optNote(30),
  city: optNote(60),
  usePix: z.boolean(),
  keyType: z.enum(["CPF_CNPJ", "EMAIL", "TELEFONE", "ALEATORIA"]),
  key: optNote(100),
  beneficiary: optNote(25),
  pixCity: optNote(15),
  confirmKeyChange: z.boolean(),
});
type SetIn = z.input<typeof settingsForm>;

export interface AgencySettingsInitial {
  legalName: string | null;
  document: string | null;
  city: string | null;
  pix: { keyType: string | null; keyMasked: string; key: string; beneficiary: string | null; city: string | null } | null;
}

const KEY_TYPE_LABEL = { CPF_CNPJ: "CPF ou CNPJ", EMAIL: "E-mail", TELEFONE: "Telefone", ALEATORIA: "Chave aleatória" } as const;

export function AgencySettingsForm({ initial }: { initial: AgencySettingsInitial }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<SetIn>({
    resolver: zodResolver(settingsForm) as never,
    defaultValues: {
      legalName: initial.legalName ?? "",
      document: initial.document ?? "",
      city: initial.city ?? "",
      usePix: Boolean(initial.pix),
      keyType: (initial.pix?.keyType as SetIn["keyType"]) ?? "CPF_CNPJ",
      key: initial.pix?.key ?? "",
      beneficiary: initial.pix?.beneficiary ?? "",
      pixCity: initial.pix?.city ?? "",
      confirmKeyChange: false,
    },
  });
  const usePix = watch("usePix");
  const keyNow = watch("key");
  const keyChanged = usePix && keyNow.trim() !== (initial.pix?.key ?? "");

  async function onSubmit(v: SetIn) {
    setFormError(null);
    if (v.usePix && (!v.key.trim() || !v.beneficiary.trim() || !v.pixCity.trim())) {
      setFormError("Para usar o PIX, informe a chave, o nome do beneficiário e a cidade.");
      return;
    }
    if (v.usePix && keyChanged && !v.confirmKeyChange) {
      setError("confirmKeyChange", { message: "Confirme a troca da chave PIX." });
      return;
    }
    try {
      const r = await api.saveAgencySettings({
        legalName: v.legalName || null,
        document: v.document || null,
        city: v.city || null,
        pix: v.usePix ? { keyType: v.keyType, key: v.key, beneficiary: v.beneficiary, city: v.pixCity } : null,
      });
      toast.success(r.keyChanged ? "Configurações salvas. A chave PIX foi alterada e registrada na auditoria." : "Configurações salvas.");
      router.refresh();
    } catch (error) {
      applyApiError<SetIn>(error, { setError, fieldMap: { legalName: "legalName", document: "document", city: "city" }, setFormError, fallback: "Não foi possível salvar. Tente novamente." });
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex max-w-2xl flex-col gap-6" aria-label="Configurações da agência">
      <FormError message={formError} />
      <fieldset className="flex flex-col gap-4">
        <legend className="mb-1 text-base font-semibold">Dados do recebedor (aparecem no recibo)</legend>
        <Field id="ag-name" label="Nome ou razão social" error={errors.legalName?.message}>
          <Input id="ag-name" autoComplete="organization" {...register("legalName")} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="ag-doc" label="CPF ou CNPJ (opcional)" error={errors.document?.message}>
            <Input id="ag-doc" autoComplete="off" {...register("document")} />
          </Field>
          <Field id="ag-city" label="Cidade do recibo" error={errors.city?.message}>
            <Input id="ag-city" autoComplete="off" {...register("city")} />
          </Field>
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-1 text-base font-semibold">Recebimento por PIX</legend>
        <p className="text-sm text-muted-foreground">
          O sistema monta o PIX “copia e cola” e o QR Code com o saldo de cada cobrança. O dinheiro vai direto para a sua conta; o sistema <strong>não recebe nem confirma</strong> o pagamento: você confere e registra.
        </p>
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" className="size-5 accent-[var(--primary)]" {...register("usePix")} /> Oferecer PIX aos clientes
        </label>
        {usePix ? (
          <>
            {initial.pix ? <p className="text-sm text-muted-foreground">Chave atual: <span className="font-medium">{initial.pix.keyMasked}</span></p> : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="pix-type" label="Tipo da chave">
                <NativeSelect id="pix-type" {...register("keyType")}>
                  {Object.entries(KEY_TYPE_LABEL).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field id="pix-key" label="Chave PIX" error={errors.key?.message}>
                <Input id="pix-key" autoComplete="off" {...register("key")} />
              </Field>
              <Field id="pix-ben" label="Nome do beneficiário" error={errors.beneficiary?.message} hint="Até 25 caracteres, como aparece no banco.">
                <Input id="pix-ben" autoComplete="off" maxLength={25} {...register("beneficiary")} />
              </Field>
              <Field id="pix-city" label="Cidade do beneficiário" error={errors.pixCity?.message} hint="Até 15 caracteres.">
                <Input id="pix-city" autoComplete="off" maxLength={15} {...register("pixCity")} />
              </Field>
            </div>
            {keyChanged ? (
              <div className="rounded-md border border-destructive/40 bg-muted p-3">
                <p className="text-sm font-medium">Atenção: trocar a chave PIX muda para onde vão os pagamentos de todas as cobranças abertas.</p>
                <label className="mt-2 flex min-h-11 items-start gap-3 text-sm">
                  <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[var(--primary)]" {...register("confirmKeyChange")} />
                  Conferi a chave e confirmo a troca. A mudança fica registrada na auditoria.
                </label>
                {errors.confirmKeyChange ? <p role="alert" className="text-sm font-medium text-destructive">{errors.confirmKeyChange.message}</p> : null}
              </div>
            ) : null}
          </>
        ) : null}
      </fieldset>
      <div>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
          {isSubmitting ? "Salvando…" : "Salvar configurações"}
        </Button>
      </div>
    </form>
  );
}
