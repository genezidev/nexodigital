import { z } from "zod";
import { invoiceDetailAgencyOut, invoiceOut, monthlyPreviewOut } from "@/server/http/dto-finance";
import type { attachBody, contentBody, cycleBody, materialBody, planBody, planVersionBody, planningPatchBody, scriptBody, scriptPatchBody, subscriptionBody } from "@/lib/schemas-fase2";

// Cliente UNICO da API do navegador. Toda chamada passa por `call`, que:
// - so fala com a propria origem (credentials same-origin, sem token em localStorage: a sessao e cookie HttpOnly);
// - valida o formato da resposta com Zod (resposta fora do contrato vira erro, nunca dado "meio certo");
// - traduz erros para mensagens em pt-BR e expoe os erros por campo (422) para os formularios.

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const errorEnvelope = z.object({
  error: z.object({ code: z.string(), message: z.string(), fields: z.record(z.string(), z.string()).optional() }),
});
// Formato do Better Auth: { code, message }.
const authError = z.object({ code: z.string().optional(), message: z.string().optional() });

const KNOWN: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "E-mail ou senha incorretos.",
  INVALID_PASSWORD: "A senha atual está incorreta.",
  BANNED_USER: "Esta conta está bloqueada. Fale com o administrador da agência.",
  INVALID_TOKEN: "Este link é inválido ou expirou. Peça um novo ao administrador.",
  PASSWORD_TOO_SHORT: "A senha precisa ter pelo menos 12 caracteres.",
  PASSWORD_TOO_LONG: "A senha pode ter no máximo 128 caracteres.",
  INVALID_INVITATION: "Este convite é inválido ou expirou. Peça um novo ao administrador.",
  EMAIL_TAKEN: "Já existe uma conta com este e-mail. Se a pessoa trabalha em outra empresa, fale com a agência para liberar o acesso.",
  INVITATION_PENDING: "Já existe um convite pendente para este e-mail.",
  EMAIL_UNAVAILABLE: "A recuperação de senha por e-mail não está disponível neste ambiente.",
  RATE_LIMITED: "Muitas tentativas. Aguarde um pouco e tente novamente.",
  FORBIDDEN: "Você não tem permissão para fazer isto.",
  UNAUTHORIZED: "Sua sessão expirou. Entre novamente.",
  NOT_FOUND: "Não encontramos o que você procura.",
  CONFIRM_MISMATCH: "O nome digitado não confere. Escreva exatamente como aparece.",
  INTERNAL: "Algo deu errado do nosso lado. Tente novamente em instantes.",
  // Suporte ao cliente (fase 4.5, lote D)
  SAME_PASSWORD: "A nova senha precisa ser diferente da atual.",
  TEMP_PASSWORD_EXPIRED: "A senha temporária venceu. Peça outra à agência.",
  PASSWORD_CHANGE_REQUIRED: "Crie a sua senha para continuar.",
  SUPPORT_READ_ONLY: "No modo suporte nada pode ser alterado.",
  SUPPORT_NOT_CLIENT_PERSON: "O suporte vale só para pessoas do cliente.",
  MEMBER_REVOKED: "Esta pessoa não tem mais acesso a este cliente.",
  MEMBER_BLOCKED: "A conta está bloqueada. Desbloqueie antes.",
  CLIENT_NOT_ACTIVE: "O cliente precisa estar ativo.",
  EMAIL_NOT_SENT: "O e-mail não foi enviado. Tente de novo ou use a senha temporária.",
  SUPPORT_REFUSED: "Não foi possível abrir o acesso de suporte.",
  NOT_IN_SUPPORT: "Não há acesso de suporte aberto.",
  // Lembretes e notificacoes no aparelho (spec 0006)
  FUTURE_PUBLICATION: "A data da publicação não pode ser no futuro.",
  PUBLICATION_TOO_OLD: "Use uma data a partir de 2015.",
  NOT_A_REGISTRATION: "Só um post registrado pelo atalho pode ser removido.",
  ALREADY_REMOVED: "Este registro já foi removido.",
  POST_ALREADY_REGISTERED: "Este link já está registrado neste cliente.",
  PAST_TIME: "Escolha uma data e hora no futuro.",
  TOO_FAR: "Agende para no máximo um ano à frente.",
  INVALID_TIME: "Informe uma data e uma hora válidas.",
  FINANCE_OWNERS_ONLY: "Lembrete que abre o Financeiro vai só para o responsável do cliente.",
  NOT_SCHEDULED: "Este lembrete já foi enviado ou cancelado.",
  PUSH_UNAVAILABLE: "As notificações no aparelho ainda não estão disponíveis.",
  PUSH_ENDPOINT: "Este navegador usa um serviço de notificações que não é aceito.",
  // Fase 2: regras de negocio recusadas pelo servidor (a mensagem do servidor nao tem acentos; esta e a oficial).
  ALREADY_DECIDED: "Esta versão já foi decidida por outra pessoa. Atualize a página para ver o resultado.",
  // Financeiro, contratos e relatorios (fase 3): a pessoa precisa saber POR QUE foi recusada.
  OVER_BALANCE: "O valor é maior que o saldo da cobrança.",
  NOT_OPEN: "Só uma cobrança emitida e não cancelada recebe pagamento.",
  ALREADY_REVERSED: "Este pagamento já foi estornado.",
  HAS_PAYMENTS: "Cobrança com pagamento não se cancela: estorne o pagamento antes.",
  INVOICE_EXISTS: "Já existe uma cobrança igual (mesma assinatura e competência).",
  ALREADY_CANCELLED: "Esta cobrança já está cancelada.",
  IDEMPOTENCY_MISMATCH: "Este pedido já foi feito com outro valor. Atualize a página.",
  DRAFT_EXISTS: "Já existe um rascunho deste relatório.",
  CONTRACT_CLOSED: "Contrato encerrado não recebe versão nova.",
  NOT_DRAFT: "Este item já foi emitido ou publicado e não pode mais ser alterado.",
  SIGNATURE_EVIDENCE_REQUIRED: "Para marcar como assinado, informe o link do documento assinado, a data e o nome de quem assinou.",
  NO_PAYMENT_WAY: "Informe o link do boleto ou habilite o PIX antes de emitir.",
  INVOICE_ISSUED: "Depois de emitida, valor, competência e descrição não mudam: cancele e crie outra.",
  DRAFT_NOT_SHAREABLE: "Contrato em rascunho não pode ser compartilhado.",
  STALE_VERSION: "Há uma versão mais recente deste conteúdo. Recarregue a página para ver a versão atual.",
  NOT_AWAITING: "Este conteúdo não está mais aguardando aprovação.",
  COMMENT_REQUIRED: "Pedir revisão exige um comentário explicando o que mudar.",
  INVALID_TRANSITION: "Esta mudança de status não é permitida a partir do status atual.",
  TERMINAL: "Este conteúdo está cancelado e não muda mais.",
  CANCEL_REASON_REQUIRED: "Cancelar exige uma justificativa de pelo menos 10 caracteres.",
  REASON_REQUIRED: "Informe uma justificativa de pelo menos 10 caracteres.",
  PUBLICATION_DATA_REQUIRED: "Publicar exige a data de publicação e a URL HTTPS (ou um arquivo de evidência).",
  PUBLICATION_URL_INVALID: "A URL de publicação precisa ser um link HTTPS válido (no Instagram, de instagram.com).",
  MATERIAL_LOCKED: "Conteúdo publicado não tem o material editado. Registre a correção como comentário.",
  NO_DRAFT: "Não há rascunho para enviar. Salve o material antes.",
  NOT_MATERIAL: "Nada de material para salvar.",
  OUTSIDE_CYCLE_MONTH: "A data precisa ficar dentro do período do ciclo (veja as datas na lista de ciclos).",
  PUBLISHED_IN_PAST: "Peça já publicada não é reagendada para o passado.",
  CYCLE_CLOSED: "Este ciclo está encerrado e não aceita a alteração.",
  CYCLE_EXISTS: "Já existe um ciclo para esta assinatura neste mês.",
  CYCLE_NOT_CLOSED: "Só ciclo encerrado pode ser reaberto.",
  CYCLE_OUTSIDE_SUBSCRIPTION: "O mês do ciclo está fora da vigência da assinatura.",
  SUBSCRIPTION_ACTIVE_EXISTS: "Este cliente já tem uma assinatura ativa. Encerre ou pause a atual antes.",
  SUBSCRIPTION_NOT_ACTIVE: "Só uma assinatura ativa pode abrir ciclo.",
  PLAN_EXISTS: "Já existe um plano com este código.",
  PLAN_VERSION_CONFLICT: "Outra versão do plano foi criada ao mesmo tempo. Atualize a página.",
  INVALID_ASSIGNEE: "O responsável precisa ser alguém da equipe atribuída a este cliente.",
  INVALID_LINK: "Link recusado: use um endereço https:// de um serviço autorizado, sem usuário, senha nem porta.",
  SCRIPT_LOCKED: "O roteiro só pode ser editado enquanto é rascunho.",
  RECORDING_SOURCE: "Informe um arquivo OU um link, não os dois.",
  NOT_AWAITING_RECORDING: "Este roteiro não está aguardando gravação.",
  RECORDING_NOT_PENDING: "Esta gravação não está aguardando conferência.",
  RECORDING_NOT_REVIEWABLE: "Esta gravação não pode receber este pedido.",
  RECORDING_NOT_RECEIVED: "Confirme o recebimento de uma gravação antes.",
  LINKED_CONTENT_STATE: "O conteúdo ligado a este roteiro ainda não está no status necessário.",
  ASSET_NOT_PENDING: "Este envio já foi encerrado. Escolha o arquivo e envie de novo.",
  INCOMPLETE_UPLOAD: "O envio terminou antes de o arquivo chegar inteiro. Envie de novo.",
  UPLOAD_IN_PROGRESS: "Este arquivo já está sendo enviado.",
  PAYLOAD_TOO_LARGE: "O arquivo é maior que o limite permitido para este tipo.",
  UNSUPPORTED_MEDIA_TYPE: "Tipo de arquivo não permitido. Use imagem JPEG, PNG ou WebP, PDF ou vídeo MP4, MOV ou WebM.",
  TYPE_NOT_ALLOWED: "Tipo de arquivo não permitido. Use imagem JPEG, PNG ou WebP, PDF ou vídeo MP4, MOV ou WebM.",
  BLOCKED_EXTENSION: "Este tipo de arquivo não é permitido por segurança.",
  STORAGE_UNAVAILABLE: "O armazenamento está indisponível no momento. Nada foi salvo; tente novamente em instantes.",
  STORAGE_QUOTA_EXCEEDED: "A cota de armazenamento deste cliente acabou. Fale com a agência.",
  LINK_EXPIRED: "O link venceu. Peça um novo.",
  // D-0025 e D-0026
  MEDIA_LINK_DUPLICATE: "Este link já está cadastrado neste item.",
  SELF_MANAGE: "Você não pode alterar o próprio acesso.",
  // Segundo fator de login (spec 0009)
  INVALID_CODE: "Código incorreto. Confira o aplicativo autenticador.",
  INVALID_BACKUP_CODE: "Código de recuperação incorreto ou já usado.",
  CODE_ALREADY_USED: "Este código já foi usado. Espere o próximo aparecer no aplicativo.",
  INVALID_TWO_FACTOR_COOKIE: "O pedido de código venceu. Entre de novo com e-mail e senha.",
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: "Muitas tentativas. Entre de novo com e-mail e senha.",
  ACCOUNT_TEMPORARILY_LOCKED: "Segundo fator travado por 15 minutos por excesso de erros.",
  MFA_ALREADY_ENABLED: "O segundo fator já está ativo. Atualize a página.",
  MFA_NOT_ENABLED: "O segundo fator não está ativo. Atualize a página.",
  MFA_NOT_PENDING: "Comece a ativação de novo.",
  MFA_REFUSED: "Não foi possível concluir. Atualize a página e tente de novo.",
};

const BY_STATUS: Record<number, string> = {
  400: "A solicitação não pôde ser entendida.",
  401: KNOWN.UNAUTHORIZED,
  403: KNOWN.FORBIDDEN,
  404: KNOWN.NOT_FOUND,
  409: "Esta ação conflita com o estado atual. Atualize a página e tente de novo.",
  410: KNOWN.INVALID_INVITATION,
  422: "Corrija os campos indicados.",
  413: KNOWN.PAYLOAD_TOO_LARGE,
  415: KNOWN.UNSUPPORTED_MEDIA_TYPE,
  429: KNOWN.RATE_LIMITED,
  503: "Este recurso está indisponível neste ambiente.",
};

function toApiError(status: number, payload: unknown): ApiError {
  const ours = errorEnvelope.safeParse(payload);
  if (ours.success) {
    const { code, message, fields } = ours.data.error;
    return new ApiError(status, code, KNOWN[code] ?? (status === 422 ? message : (BY_STATUS[status] ?? message)), fields);
  }
  const theirs = authError.safeParse(payload);
  const code = theirs.success && theirs.data.code ? theirs.data.code : "ERROR";
  const message = KNOWN[code] ?? BY_STATUS[status] ?? KNOWN.INTERNAL;
  return new ApiError(status, code, message);
}

const notificationsOut = z.object({
  unread: z.number(),
  items: z.array(
    z.object({
      id: z.string(),
      clientName: z.string(),
      type: z.string(),
      title: z.string(),
      detail: z.string().nullable(),
      href: z.string(),
      readAt: z.string().nullable(),
      createdAt: z.string(),
    }),
  ),
});
export type NotificationsPayload = z.infer<typeof notificationsOut>;

const metricImportPreviewOut = z.object({
  headers: z.array(z.string()),
  fileHash: z.string(),
  alreadyImported: z.boolean(),
  read: z.number(),
  errors: z.array(z.object({ line: z.number(), message: z.string() })),
  absent: z.number(),
  duplicates: z.number(),
  counts: z.object({ novo: z.number(), revisao: z.number(), igual: z.number() }),
  sample: z.array(z.object({ line: z.number(), metricKey: z.string(), periodStart: z.string(), periodEnd: z.string(), value: z.number(), status: z.enum(["CRIADO", "REVISADO", "IGUAL"]), previous: z.number().nullable() })),
});
export type MetricImportPreview = z.infer<typeof metricImportPreviewOut>;

async function call<S extends z.ZodType>(method: string, path: string, schema: S, body?: unknown): Promise<z.output<S>> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: body === undefined ? { Accept: "application/json" } : { Accept: "application/json", "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    throw new ApiError(0, "NETWORK", "Sem conexão com o servidor. Verifique sua internet e tente de novo.");
  }
  if (response.status === 204) return schema.parse(undefined);
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    payload = undefined;
  }
  if (!response.ok) throw toApiError(response.status, payload);
  const parsed = schema.safeParse(payload);
  if (!parsed.success) throw new ApiError(502, "BAD_RESPONSE", "O servidor respondeu em um formato inesperado. Tente novamente.");
  return parsed.data;
}

const nothing = z.undefined();
const okBody = z.object({ ok: z.literal(true) });
const user = z.object({ user: z.object({ id: z.string() }) });
// Login: ou ja entrou, ou falta o codigo do segundo fator (spec 0009).
const signInOut = z.union([z.object({ twoFactorRedirect: z.literal(true) }), user]);
const backupCodesOut = z.object({ backupCodes: z.array(z.string()) });

// ---------- Fase 2 ----------
// Mesmo molde: so a propria origem, resposta validada com Zod, erro traduzido. O cliente (clientId) das rotas
// /api/admin/clients/[id] e apenas o ALVO da acao: o servidor reconfere a permissao em cada chamada.
export type Scope = { kind: "admin"; clientId: string } | { kind: "portal" };
const base = (scope: Scope) => (scope.kind === "admin" ? `/api/admin/clients/${encodeURIComponent(scope.clientId)}` : "/api/portal");
const enc = encodeURIComponent;
/** Banco de ideias: com o cliente, a rota da agencia; sem, a do portal. */
const ideaPath = (clientId: string | undefined) => (clientId ? `/api/admin/clients/${enc(clientId)}/ideas` : "/api/portal/ideas");
const idBody = z.object({ id: z.string() });
const statusBody = z.object({ ok: z.literal(true), status: z.string().optional() });
const uploadTarget = z.object({
  assetId: z.string(),
  path: z.string().startsWith("/api/files/upload/"),
  method: z.literal("PUT"),
  expiresAt: z.string(),
  maxBytes: z.number(),
});
const downloadLink = z.object({ path: z.string().startsWith("/api/files/download/"), expiresAt: z.string() });
const versionResult = z.object({ versionId: z.string() });
const purgePreview = z.object({
  name: z.string(),
  items: z.array(z.object({ label: z.string(), count: z.number() })),
  clients: z.array(z.object({ name: z.string(), subscriptions: z.number() })),
  word: z.string().optional(),
});
export type PurgePreviewDto = z.output<typeof purgePreview>;
const purgeDone = z.object({ ok: z.literal(true), filesPending: z.number() });

export type PlanInput = z.input<typeof planBody>;
export type PlanVersionInput = z.input<typeof planVersionBody>;
export type SubscriptionInput = z.input<typeof subscriptionBody>;
export type CycleInput = z.input<typeof cycleBody>;
export type ContentInput = z.input<typeof contentBody>;
export type PlanningPatch = z.input<typeof planningPatchBody>;
export type MaterialInput = z.input<typeof materialBody>;
export type ScriptInput = z.input<typeof scriptBody>;
export type ScriptPatch = z.input<typeof scriptPatchBody>;
export type AttachInput = z.input<typeof attachBody>;

const apiFase2 = {
  // plano (catalogo da agencia)
  createPlan: (input: PlanInput) => call("POST", "/api/admin/plans", idBody, input),
  createPlanVersion: (planId: string, input: PlanVersionInput) => call("POST", `/api/admin/plans/${enc(planId)}/versions`, idBody, input),
  deactivatePlan: (planId: string) => call("POST", `/api/admin/plans/${enc(planId)}/deactivate`, okBody, {}),
  editPlan: (planId: string, input: PlanVersionInput) => call("PATCH", `/api/admin/plans/${enc(planId)}`, idBody, input),
  // exclusao definitiva (so ADMIN): primeiro o que sairia, depois a exclusao com o nome digitado
  previewPlanPurge: (planId: string) => call("GET", `/api/admin/plans/${enc(planId)}/purge`, purgePreview),
  purgePlan: (planId: string, confirm: string) => call("POST", `/api/admin/plans/${enc(planId)}/purge`, purgeDone, { confirm }),
  previewPlanVersionPurge: (planId: string) => call("GET", `/api/admin/plans/${enc(planId)}/purge-version`, purgePreview),
  purgePlanVersion: (planId: string, confirm: string) => call("POST", `/api/admin/plans/${enc(planId)}/purge-version`, purgeDone, { confirm }),
  previewItemPurge: (clientId: string, kind: string, id: string) => call("GET", `/api/admin/clients/${enc(clientId)}/purge-item/${enc(kind)}/${enc(id)}`, purgePreview),
  purgeItem: (clientId: string, kind: string, id: string, confirm: string) => call("POST", `/api/admin/clients/${enc(clientId)}/purge-item/${enc(kind)}/${enc(id)}`, purgeDone, { confirm }),
  previewClientPurge: (clientId: string) => call("GET", `/api/admin/clients/${enc(clientId)}/purge`, purgePreview),
  purgeClient: (clientId: string, confirm: string) => call("POST", `/api/admin/clients/${enc(clientId)}/purge`, purgeDone, { confirm }),
  previewSubscriptionPurge: (clientId: string, id: string) => call("GET", `/api/admin/clients/${enc(clientId)}/subscriptions/${enc(id)}/purge`, purgePreview),
  purgeSubscription: (clientId: string, id: string, confirm: string) => call("POST", `/api/admin/clients/${enc(clientId)}/subscriptions/${enc(id)}/purge`, purgeDone, { confirm }),
  // assinatura e ciclo
  createSubscription: (clientId: string, input: SubscriptionInput) => call("POST", `/api/admin/clients/${enc(clientId)}/subscriptions`, idBody, input),
  patchSubscription: (clientId: string, id: string, input: { status?: "ATIVA" | "PAUSADA" | "ENCERRADA"; endsOn?: string | null; billingDay?: number }) =>
    call("PATCH", `/api/admin/clients/${enc(clientId)}/subscriptions/${enc(id)}`, okBody, input),
  openCycle: (clientId: string, input: CycleInput) => call("POST", `/api/admin/clients/${enc(clientId)}/cycles`, idBody, input),
  createIdea: (scope: string | undefined, body: unknown) => call("POST", ideaPath(scope), z.object({ id: z.string() }), body),
  editIdea: (scope: string | undefined, id: string, body: unknown) => call("PATCH", `${ideaPath(scope)}/${enc(id)}`, okBody, body),
  deleteIdea: (scope: string | undefined, id: string) => call("DELETE", `${ideaPath(scope)}/${enc(id)}`, okBody),
  setIdeaUsed: (clientId: string, id: string, body: { used: boolean; contentId?: string | null }) => call("POST", `${ideaPath(clientId)}/${enc(id)}/used`, okBody, body),
  approveByDeadline: (clientId: string, contentId: string) => call("POST", `/api/admin/clients/${enc(clientId)}/contents/${enc(contentId)}/approve-overdue`, okBody, {}),
  setCyclePeriod: (clientId: string, cycleId: string, input: { startsOn: string; endsOn: string }) => call("PUT", `/api/admin/clients/${enc(clientId)}/cycles/${enc(cycleId)}/period`, okBody, input),
  setCycleQuota: (clientId: string, cycleId: string, input: { quota: number; reason: string }) =>
    call("PUT", `/api/admin/clients/${enc(clientId)}/cycles/${enc(cycleId)}/quota`, okBody, input),
  closeCycle: (clientId: string, cycleId: string) => call("POST", `/api/admin/clients/${enc(clientId)}/cycles/${enc(cycleId)}/close`, okBody, {}),
  reopenCycle: (clientId: string, cycleId: string, reason: string) =>
    call("POST", `/api/admin/clients/${enc(clientId)}/cycles/${enc(cycleId)}/reopen`, okBody, { reason }),
  // conteudo
  createContent: (clientId: string, input: ContentInput) => call("POST", `/api/admin/clients/${enc(clientId)}/contents`, idBody, input),
  patchPlanning: (clientId: string, contentId: string, input: PlanningPatch) =>
    call("PATCH", `/api/admin/clients/${enc(clientId)}/contents/${enc(contentId)}`, okBody, input),
  saveMaterial: (clientId: string, contentId: string, input: MaterialInput) =>
    call("PUT", `/api/admin/clients/${enc(clientId)}/contents/${enc(contentId)}/material`, versionResult, input),
  sendVersion: (clientId: string, contentId: string, expectedVersionId?: string) =>
    call("POST", `/api/admin/clients/${enc(clientId)}/contents/${enc(contentId)}/send`, versionResult, expectedVersionId ? { expectedVersionId } : {}),
  setContentStatus: (clientId: string, contentId: string, input: { to: string; cancelReason?: string; publishedAt?: string; publicationUrl?: string }) =>
    call("POST", `/api/admin/clients/${enc(clientId)}/contents/${enc(contentId)}/status`, statusBody, input),
  reschedule: (clientId: string, contentId: string, plannedOn: string) =>
    call("PUT", `/api/admin/clients/${enc(clientId)}/contents/${enc(contentId)}/schedule`, okBody, { plannedOn }),
  setClassification: (clientId: string, contentId: string, input: { countsTowardQuota?: boolean; isBonus?: boolean }) =>
    call("PUT", `/api/admin/clients/${enc(clientId)}/contents/${enc(contentId)}/classification`, okBody, input),
  setVisibility: (clientId: string, contentId: string, visibility: "INTERNO" | "COMPARTILHADO") =>
    call("PUT", `/api/admin/clients/${enc(clientId)}/contents/${enc(contentId)}/visibility`, okBody, { visibility }),
  moveToCycle: (clientId: string, contentId: string, input: { cycleId: string; reason: string }) =>
    call("PUT", `/api/admin/clients/${enc(clientId)}/contents/${enc(contentId)}/cycle`, okBody, input),
  addContentComment: (scope: Scope, contentId: string, input: { body: string; visibility?: "INTERNO" | "COMPARTILHADO"; versionId?: string }) =>
    call("POST", `${base(scope)}/contents/${enc(contentId)}/comments`, idBody, input),
  decide: (contentId: string, versionId: string, input: { decision: "APROVADO" | "REVISAO_SOLICITADA"; comment?: string }) =>
    call(
      "POST",
      `/api/portal/contents/${enc(contentId)}/versions/${enc(versionId)}/decision`,
      z.object({ approvalId: z.string(), replayed: z.boolean(), decision: z.string() }),
      input,
    ),
  // roteiro e gravacao
  decideScript: (scriptId: string, input: { decision: "APROVADO" | "AJUSTE"; comment?: string }) =>
    call("POST", `/api/portal/scripts/${enc(scriptId)}/decision`, z.object({ ok: z.literal(true), status: z.string() }), input),
  createScript: (clientId: string, input: ScriptInput) => call("POST", `/api/admin/clients/${enc(clientId)}/scripts`, idBody, input),
  patchScript: (clientId: string, scriptId: string, input: ScriptPatch) =>
    call("PATCH", `/api/admin/clients/${enc(clientId)}/scripts/${enc(scriptId)}`, okBody, input),
  setScriptStatus: (clientId: string, scriptId: string, input: { to: string; rerecording?: boolean; justification?: string }) =>
    call("POST", `/api/admin/clients/${enc(clientId)}/scripts/${enc(scriptId)}/status`, statusBody, input),
  addScriptComment: (scope: Scope, scriptId: string, input: { body: string; visibility?: "INTERNO" | "COMPARTILHADO" }) =>
    call("POST", `${base(scope)}/scripts/${enc(scriptId)}/comments`, idBody, input),
  submitRecording: (scope: Scope, scriptId: string, input: { assetId?: string; url?: string; imageRightsConfirmed?: boolean }) =>
    call("POST", `${base(scope)}/scripts/${enc(scriptId)}/recordings`, z.object({ id: z.string(), replayed: z.boolean() }), input),
  confirmRecording: (clientId: string, recordingId: string) =>
    call("POST", `/api/admin/clients/${enc(clientId)}/recordings/${enc(recordingId)}/confirm`, okBody, {}),
  requestRerecording: (clientId: string, recordingId: string, justification: string) =>
    call("POST", `/api/admin/clients/${enc(clientId)}/recordings/${enc(recordingId)}/rerecording`, okBody, { justification }),
  // arquivos: pedido de alvo, vinculo, download e exclusao (os bytes vao por `uploadFile`, em upload.ts)
  initUpload: (scope: Scope, input: { originalName: string; mimeType: string; bytes: number; visibility?: "INTERNO" | "COMPARTILHADO" }) =>
    call("POST", `${base(scope)}/assets`, uploadTarget, input),
  attachAsset: (clientId: string, assetId: string, input: AttachInput) =>
    call("POST", `/api/admin/clients/${enc(clientId)}/assets/${enc(assetId)}/links`, z.object({ id: z.string() }), input),
  detachLink: (clientId: string, linkId: string) => call("DELETE", `/api/admin/clients/${enc(clientId)}/asset-links/${enc(linkId)}`, okBody),
  setAssetVisibility: (clientId: string, assetId: string, visibility: "INTERNO" | "COMPARTILHADO") =>
    call("PATCH", `/api/admin/clients/${enc(clientId)}/assets/${enc(assetId)}`, okBody, { visibility }),
  // D-0025: links de midia externos (so o texto do endereco; o servidor nunca o abre)
  createMediaLink: (scope: Scope, input: { label: string; url: string; kind: string; versionId?: string; scriptId?: string; recordingId?: string }) =>
    call("POST", `${base(scope)}/media-links`, idBody.extend({ host: z.string() }), input),
  deleteMediaLink: (scope: Scope, id: string) => call("DELETE", `${base(scope)}/media-links/${enc(id)}`, okBody),
  // D-0026: o dono do cliente gerencia a propria equipe (cliente vem da sessao)
  inviteTeamMember: (input: { email: string; approve: boolean }) =>
    call("POST", "/api/portal/team/invitations", z.object({ invitationId: z.uuid(), link: z.url(), expiresAt: z.string(), emailSent: z.boolean() }), input),
  revokeTeamInvitation: (invitationId: string) => call("DELETE", `/api/portal/team/invitations/${enc(invitationId)}`, okBody),
  setTeamMemberApproval: (memberId: string, approve: boolean) => call("PATCH", `/api/portal/team/members/${enc(memberId)}`, okBody.extend({ canApprove: z.boolean() }), { approve }),
  setTeamMemberActive: (memberId: string, active: boolean) => call("PATCH", `/api/portal/team/members/${enc(memberId)}`, okBody.extend({ active: z.boolean() }), { active }),
  deleteAsset: (scope: Scope, assetId: string) => call("DELETE", `${base(scope)}/assets/${enc(assetId)}`, okBody),
  downloadLink: (scope: Scope, assetId: string) => call("POST", `${base(scope)}/assets/${enc(assetId)}/download`, downloadLink, {}),
};

export const api = {
  ...apiFase2,
  login: (input: { email: string; password: string }) => call("POST", "/api/auth/sign-in/email", signInOut, input),
  verifyLoginCode: (input: { code: string; trustDevice: boolean }, backup: boolean) =>
    call("POST", `/api/auth/two-factor/${backup ? "verify-backup-code" : "verify-totp"}`, user, input),
  mfaSetup: (input: { password: string }) => call("POST", "/api/me/mfa/setup", z.object({ qr: z.string().startsWith("data:image/png;base64,"), secret: z.string() }), input),
  mfaConfirm: (input: { code: string }) => call("POST", "/api/me/mfa/confirm", backupCodesOut, input),
  mfaDisable: (input: { password: string; code: string }) => call("POST", "/api/me/mfa/disable", okBody, input),
  mfaBackupCodes: (input: { password: string; code: string }) => call("POST", "/api/me/mfa/backup-codes", backupCodesOut, input),
  logout: () => call("POST", "/api/auth/sign-out", z.object({ success: z.boolean() }), {}),
  requestPasswordReset: (input: { email: string }) =>
    call("POST", "/api/auth/request-password-reset", z.object({ status: z.boolean() }), { ...input, redirectTo: "/reset-password" }),
  resetPassword: (input: { token: string; newPassword: string }) =>
    call("POST", "/api/auth/reset-password", z.object({ status: z.boolean() }), input),
  changePassword: (input: { currentPassword: string; newPassword: string }) =>
    call("POST", "/api/auth/change-password", user, { ...input, revokeOtherSessions: true }),
  acceptInvitation: (input: { token: string; name: string; password: string }) =>
    call("POST", "/api/invitations/accept", okBody, input),

  createClient: (input: { name: string; contactName?: string; contactEmail?: string; timezone: string }) =>
    call("POST", "/api/admin/clients", z.object({ id: z.uuid(), name: z.string(), slug: z.string(), timezone: z.string() }), input),
  createInvitation: (clientId: string, input: { email: string; role: "CLIENT_OWNER" | "CLIENT_COLLABORATOR" }) =>
    call(
      "POST",
      `/api/admin/clients/${encodeURIComponent(clientId)}/invitations`,
      z.object({ invitationId: z.uuid(), link: z.url(), expiresAt: z.string(), emailSent: z.boolean() }),
      input,
    ),
  revokeInvitation: (clientId: string, invitationId: string) =>
    call("DELETE", `/api/admin/clients/${encodeURIComponent(clientId)}/invitations/${encodeURIComponent(invitationId)}`, nothing),
  setClientStatus: (clientId: string, status: "ACTIVE" | "SUSPENDED" | "ARCHIVED") =>
    call("PATCH", `/api/admin/clients/${encodeURIComponent(clientId)}`, z.object({ id: z.string(), status: z.string() }), { status }),
  setMemberBlocked: (clientId: string, memberId: string, blocked: boolean) =>
    call(
      "PUT",
      `/api/admin/clients/${encodeURIComponent(clientId)}/members/${encodeURIComponent(memberId)}/blocked`,
      z.object({ blocked: z.boolean(), sessionsRevoked: z.number() }),
      { blocked },
    ),
  // suporte ao cliente (so ADMIN)
  createTempPassword: (clientId: string, memberId: string) =>
    call(
      "POST",
      `/api/admin/clients/${encodeURIComponent(clientId)}/members/${encodeURIComponent(memberId)}/temp-password`,
      z.object({ password: z.string(), expiresAt: z.string(), email: z.string(), name: z.string(), loginUrl: z.string() }),
      {},
    ),
  sendResetLink: (clientId: string, memberId: string) =>
    call("POST", `/api/admin/clients/${encodeURIComponent(clientId)}/members/${encodeURIComponent(memberId)}/reset-link`, z.object({ ok: z.boolean(), email: z.string() }), {}),
  startSupport: (clientId: string, memberId: string) =>
    call("POST", `/api/admin/clients/${encodeURIComponent(clientId)}/members/${encodeURIComponent(memberId)}/support`, z.object({ ok: z.boolean() }), {}),
  stopSupport: () => call("POST", "/api/support/stop", z.object({ ok: z.boolean(), returnTo: z.string() }), {}),
  revokeMemberSessions: (clientId: string, memberId: string) =>
    call(
      "DELETE",
      `/api/admin/clients/${encodeURIComponent(clientId)}/members/${encodeURIComponent(memberId)}/sessions`,
      z.object({ sessionsRevoked: z.number() }),
    ),

  switchClient: (clientId: string) => call("POST", "/api/portal/context", nothing, { clientId }),
  setName: (name: string) => call("PATCH", "/api/me/profile", z.object({ name: z.string() }), { name }),
  notifications: (limit = 20) => call("GET", `/api/me/notifications?limit=${limit}`, notificationsOut),
  markNotificationRead: (id: string) => call("POST", `/api/me/notifications/${encodeURIComponent(id)}/read`, z.object({ updated: z.number() }), {}),
  markAllNotificationsRead: () => call("POST", "/api/me/notifications/read-all", z.object({ updated: z.number() }), {}),
  // financeiro (fase 3): so a agencia chama estas rotas; o dono do cliente so le (paginas do servidor)
  createInvoice: (clientId: string, input: Record<string, unknown>) =>
    call("POST", `/api/admin/clients/${enc(clientId)}/invoices`, z.object({ invoice: invoiceOut, replayed: z.boolean() }), input),
  editInvoice: (clientId: string, invoiceId: string, input: Record<string, unknown>) =>
    call("PATCH", `/api/admin/clients/${enc(clientId)}/invoices/${enc(invoiceId)}`, invoiceDetailAgencyOut, input),
  issueInvoice: (clientId: string, invoiceId: string) => call("POST", `/api/admin/clients/${enc(clientId)}/invoices/${enc(invoiceId)}/issue`, z.object({ id: z.string(), status: z.string() }), {}),
  cancelInvoice: (clientId: string, invoiceId: string, reason: string) =>
    call("POST", `/api/admin/clients/${enc(clientId)}/invoices/${enc(invoiceId)}/cancel`, z.object({ id: z.string(), status: z.string() }), { reason }),
  recordPayment: (clientId: string, invoiceId: string, input: Record<string, unknown>) =>
    call("POST", `/api/admin/clients/${enc(clientId)}/invoices/${enc(invoiceId)}/payments`, z.object({ paymentId: z.string(), replayed: z.boolean(), receipt: z.string().nullable() }), input),
  reversePayment: (clientId: string, paymentId: string, input: { reason: string; idempotencyKey: string }) =>
    call("POST", `/api/admin/clients/${enc(clientId)}/payments/${enc(paymentId)}/reverse`, z.object({ reversalId: z.string(), replayed: z.boolean() }), input),
  monthlyPreview: (clientId: string, subscriptionId: string, year: number, month: number) =>
    call("GET", `/api/admin/clients/${enc(clientId)}/invoices/monthly?subscriptionId=${enc(subscriptionId)}&year=${year}&month=${month}`, monthlyPreviewOut),
  createMonthly: (clientId: string, input: { subscriptionId: string; year: number; month: number }) =>
    call("POST", `/api/admin/clients/${enc(clientId)}/invoices/monthly`, z.object({ invoice: invoiceOut }), input),
  // contratos e relatorios (fase 3): so a agencia chama estas rotas
  createContract: (clientId: string, input: Record<string, unknown>) => call("POST", `/api/admin/clients/${enc(clientId)}/contracts`, idBody, input),
  patchContract: (clientId: string, contractId: string, input: Record<string, unknown>) => call("PATCH", `/api/admin/clients/${enc(clientId)}/contracts/${enc(contractId)}`, z.object({ id: z.string() }), input),
  addContractVersion: (clientId: string, contractId: string, input: Record<string, unknown>) => call("POST", `/api/admin/clients/${enc(clientId)}/contracts/${enc(contractId)}/versions`, z.object({ versionId: z.string() }), input),
  createReport: (clientId: string, input: Record<string, unknown>) => call("POST", `/api/admin/clients/${enc(clientId)}/reports`, z.object({ reportId: z.string() }), input),
  putReportDraft: (clientId: string, versionId: string, input: Record<string, unknown>) => call("PUT", `/api/admin/clients/${enc(clientId)}/report-versions/${enc(versionId)}`, z.object({ versionId: z.string() }), input),
  startNewReportVersion: (clientId: string, reportId: string) => call("POST", `/api/admin/clients/${enc(clientId)}/reports/${enc(reportId)}/versions`, z.object({ versionId: z.string() }), {}),
  publishReportVersion: (clientId: string, versionId: string) => call("POST", `/api/admin/clients/${enc(clientId)}/report-versions/${enc(versionId)}/publish`, z.object({ reportId: z.string() }), {}),
  setStaffFinanceAccess: (clientId: string, memberId: string, allowed: boolean) =>
    call("PUT", `/api/admin/clients/${enc(clientId)}/members/${enc(memberId)}/finance-access`, z.object({ allowed: z.boolean() }), { allowed }),
  saveAgencySettings: (input: Record<string, unknown>) => call("PUT", "/api/admin/agency-settings", z.object({ ok: z.literal(true), keyChanged: z.boolean() }), input),
  setEmailPreferences: (input: { emailImmediate: boolean; emailDigest: boolean }) =>
    call("PUT", "/api/me/email-preferences", z.object({ emailImmediate: z.boolean(), emailDigest: z.boolean() }), input),
  // indicadores (fase 4): a agencia escreve; o cliente so le o publicado (paginas do servidor)
  createMetricAccount: (clientId: string, input: { network: string; handle: string }) => call("POST", `/api/admin/clients/${enc(clientId)}/metric-accounts`, z.object({ id: z.string() }), input),
  setMetricAccountActive: (clientId: string, accountId: string, active: boolean) => call("PATCH", `/api/admin/clients/${enc(clientId)}/metric-accounts/${enc(accountId)}`, z.object({ ok: z.literal(true) }), { active }),
  recordMetric: (clientId: string, input: Record<string, unknown>) => call("POST", `/api/admin/clients/${enc(clientId)}/metrics`, z.object({ outcome: z.enum(["CRIADO", "REVISADO", "IGUAL"]) }), input),
  previewMetricImport: (clientId: string, input: Record<string, unknown>) => call("POST", `/api/admin/clients/${enc(clientId)}/metrics/import/preview`, metricImportPreviewOut, input),
  confirmMetricImport: (clientId: string, input: Record<string, unknown>) =>
    call("POST", `/api/admin/clients/${enc(clientId)}/metrics/import`, z.object({ importId: z.string(), created: z.number(), revised: z.number(), unchanged: z.number(), absent: z.number(), duplicates: z.number(), fileName: z.string() }), input),
  publishMetrics: (clientId: string, input: { from: string; to: string }) => call("POST", `/api/admin/clients/${enc(clientId)}/metrics/publish`, z.object({ published: z.number() }), input),
  // central de links (fase 4): a agencia escreve; o cliente so le o publicado (paginas do servidor)
  createLinkPage: (clientId: string, input: { title: string; url: string }) => call("POST", `/api/admin/clients/${enc(clientId)}/links/pages`, z.object({ id: z.string() }), input),
  createLinkButton: (clientId: string, input: Record<string, unknown>) => call("POST", `/api/admin/clients/${enc(clientId)}/links/buttons`, z.object({ id: z.string() }), input),
  setLinkActive: (clientId: string, input: { kind: "page" | "button"; id: string; active: boolean }) => call("PATCH", `/api/admin/clients/${enc(clientId)}/links/active`, z.object({ ok: z.literal(true) }), input),
  recordLinkMetric: (clientId: string, input: Record<string, unknown>) => call("POST", `/api/admin/clients/${enc(clientId)}/links/metrics`, z.object({ outcome: z.enum(["CRIADO", "REVISADO", "IGUAL"]) }), input),
  publishLinkMetrics: (clientId: string, input: { from: string; to: string }) => call("POST", `/api/admin/clients/${enc(clientId)}/links/publish`, z.object({ published: z.number() }), input),
  // melhorias (fase 4): a agencia escreve; o cliente so le a compartilhada e concluida (paginas do servidor)
  createImprovement: (clientId: string, input: Record<string, unknown>) => call("POST", `/api/admin/clients/${enc(clientId)}/improvements`, z.object({ id: z.string() }), input),
  editImprovement: (clientId: string, id: string, input: Record<string, unknown>) => call("PATCH", `/api/admin/clients/${enc(clientId)}/improvements/${enc(id)}`, z.object({ ok: z.literal(true) }), input),
  setImprovementStatus: (clientId: string, id: string, input: { to: string; observedBenefit?: string | null }) => call("POST", `/api/admin/clients/${enc(clientId)}/improvements/${enc(id)}/status`, z.object({ status: z.string() }), input),
  addImprovementEvidence: (clientId: string, id: string, input: { url: string; label?: string | null }) => call("POST", `/api/admin/clients/${enc(clientId)}/improvements/${enc(id)}/evidence`, z.object({ id: z.string() }), input),
  setImprovementVisibility: (clientId: string, id: string, visibility: "INTERNO" | "COMPARTILHADO") => call("POST", `/api/admin/clients/${enc(clientId)}/improvements/${enc(id)}/visibility`, z.object({ visibility: z.string() }), { visibility }),
  // reunioes (fase 4): a agencia escreve; o cliente so le o compartilhado (paginas do servidor)
  createMeeting: (clientId: string, input: Record<string, unknown>) => call("POST", `/api/admin/clients/${enc(clientId)}/meetings`, z.object({ id: z.string() }), input),
  editMeeting: (clientId: string, id: string, input: Record<string, unknown>) => call("PATCH", `/api/admin/clients/${enc(clientId)}/meetings/${enc(id)}`, z.object({ ok: z.literal(true) }), input),
  setMeetingStatus: (clientId: string, id: string, input: { to: string; minutes?: string | null }) => call("POST", `/api/admin/clients/${enc(clientId)}/meetings/${enc(id)}/status`, z.object({ status: z.string() }), input),
  setMeetingVisibility: (clientId: string, id: string, visibility: "INTERNO" | "COMPARTILHADO") => call("POST", `/api/admin/clients/${enc(clientId)}/meetings/${enc(id)}/visibility`, z.object({ visibility: z.string() }), { visibility }),
  saveMeetingMinutes: (clientId: string, id: string, minutes: string | null) => call("POST", `/api/admin/clients/${enc(clientId)}/meetings/${enc(id)}/minutes`, z.object({ ok: z.literal(true) }), { minutes }),
  addMeetingDecision: (clientId: string, id: string, text: string) => call("POST", `/api/admin/clients/${enc(clientId)}/meetings/${enc(id)}/decisions`, z.object({ id: z.string() }), { text }),
  addMeetingTask: (clientId: string, id: string, input: Record<string, unknown>) => call("POST", `/api/admin/clients/${enc(clientId)}/meetings/${enc(id)}/tasks`, z.object({ id: z.string() }), input),
  updateMeetingTask: (clientId: string, id: string, taskId: string, input: Record<string, unknown>) => call("PATCH", `/api/admin/clients/${enc(clientId)}/meetings/${enc(id)}/tasks/${enc(taskId)}`, z.object({ ok: z.literal(true) }), input),
  // publicacao anterior ao portal (spec 0007): so a agencia
  registerPublishedPost: (clientId: string, input: Record<string, unknown>) => call("POST", `/api/admin/clients/${enc(clientId)}/published-posts`, z.object({ id: z.string() }), input),
  removeRegisteredPost: (clientId: string, contentId: string) => call("POST", `/api/admin/clients/${enc(clientId)}/published-posts/${enc(contentId)}/remove`, z.object({ ok: z.literal(true) }), {}),
  // lembretes (spec 0006): so a agencia; push: o aparelho da propria pessoa
  createReminder: (clientId: string, input: Record<string, unknown>) => call("POST", `/api/admin/clients/${enc(clientId)}/reminders`, z.object({ id: z.string() }), input),
  cancelReminder: (clientId: string, id: string) => call("POST", `/api/admin/clients/${enc(clientId)}/reminders/${enc(id)}/cancel`, z.object({ ok: z.literal(true) }), {}),
  sendReminderNow: (clientId: string, id: string) => call("POST", `/api/admin/clients/${enc(clientId)}/reminders/${enc(id)}/send`, z.object({ ok: z.literal(true), recipients: z.number() }), {}),
  subscribePush: (input: { endpoint: string; keys: { p256dh: string; auth: string } }) => call("POST", "/api/me/push", z.object({ ok: z.literal(true) }), input),
  unsubscribePush: (endpoint: string) => call("DELETE", "/api/me/push", z.object({ ok: z.literal(true) }), { endpoint }),
  setTheme: (theme: "SYSTEM" | "LIGHT" | "DARK") => call("PUT", "/api/me/theme", z.object({ theme: z.enum(["SYSTEM", "LIGHT", "DARK"]) }), { theme }),
};
