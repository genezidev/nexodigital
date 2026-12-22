import { systemContextForAdmin, type TenantContext } from "@/server/authorization/context";
import { assertCan } from "@/server/authorization/permissions";
import type { Db } from "@/server/db/client";
import { withSystemScoped, withTenant, type SystemScoped } from "@/server/db/scope";
import { ConflictError, DomainRuleError, NotFoundError } from "@/server/errors";
import { recordSystemAudit } from "@/server/repositories/audit";
import { getSubscription } from "@/server/repositories/subscriptions";
import { assertAdmin, isUuid, type Actor } from "@/server/services/access";
import { getStorage } from "@/server/storage";

// Exclusao DEFINITIVA de cliente, plano e assinatura (fase 4.5, lote C; decisao do dono de 2026-12-01). So o ADMIN, digitando o
// nome. Quem apaga e o banco (funcoes nexo_purge_*, o app nao tem DELETE nas tabelas): no mesmo comando ele guarda uma copia do que
// saiu, por 14 dias, ilegivel para o app. O ensaio (dry run) roda a MESMA exclusao e desfaz, para mostrar os numeros reais.
// A auditoria registra que houve exclusao e quantas linhas sairam, nunca o nome nem dados do cliente.

interface RawResult {
  name: string;
  clientId?: string;
  code?: string;
  counts: Record<string, number>;
  storageKeys: string[];
  usersRemoved?: number;
  usersAnonymized?: number;
  /** Versao de plano com assinaturas: nada foi apagado. */
  blocked?: number;
  clients?: { name: string; subscriptions: number }[];
  /** Item avulso: cobranca com pagamento e contrato enviado pedem a palavra digitada. */
  typed?: boolean;
}

export interface PurgePreview {
  name: string;
  items: { label: string; count: number }[];
  clients: { name: string; subscriptions: number }[];
  /** Palavra que a pessoa precisa digitar; ausente quando basta confirmar com um clique. */
  word?: string;
}

export const CONFIRM_WORD = "EXCLUIR";

export interface PurgeOutcome {
  /** Arquivos que nao puderam ir para a lixeira agora; a limpeza de orfaos recolhe depois. */
  filesPending: number;
}

// So o que a pessoa reconhece; tabelas de apoio (versoes de texto, vinculos, fila de e-mail) nao entram na lista.
const LABELS: [string, string][] = [
  ["subscriptions", "Assinaturas"],
  ["editorial_cycles", "Ciclos mensais"],
  ["contents", "Peças de conteúdo"],
  ["content_ideas", "Ideias do banco"],
  ["approvals", "Aprovações"],
  ["comments", "Comentários"],
  ["scripts", "Roteiros"],
  ["recordings", "Gravações"],
  ["assets", "Arquivos"],
  ["invoices", "Cobranças"],
  ["payments", "Pagamentos e estornos"],
  ["contracts", "Contratos"],
  ["reports", "Relatórios"],
  ["metric_snapshots", "Números de indicadores"],
  ["link_pages", "Páginas de links"],
  ["improvements", "Melhorias"],
  ["meetings", "Reuniões"],
  ["client_members", "Pessoas com acesso"],
  ["users", "Contas de acesso apagadas"],
  ["audit_logs", "Registros de auditoria"],
  ["scheduled_reminders", "Lembretes"],
  ["meeting_tasks", "Tarefas de reunião"],
  ["meeting_decisions", "Decisões de reunião"],
  ["improvement_evidence", "Evidências"],
  ["link_buttons", "Botões de link"],
  ["link_metrics", "Números de links"],
  ["contract_versions", "Versões de contrato"],
];

function preview(r: RawResult): PurgePreview {
  const items = LABELS.flatMap(([key, label]) => (r.counts[key] ? [{ label, count: r.counts[key] }] : []));
  return { name: r.name, items, clients: r.clients ?? [], ...(r.typed ? { word: CONFIRM_WORD } : {}) };
}

type Kind = "client" | "plan" | "planVersion" | "subscription";

async function call(s: SystemScoped, kind: Kind, id: string, actorId: string, confirm: string, dry: boolean): Promise<RawResult> {
  const rows =
    kind === "client"
      ? await s.tx.$queryRaw<{ r: RawResult }[]>`SELECT nexo_purge_client(${id}::uuid, ${actorId}::uuid, ${confirm}, ${dry}) AS r`
      : kind === "plan"
        ? await s.tx.$queryRaw<{ r: RawResult }[]>`SELECT nexo_purge_plan(${id}::uuid, ${actorId}::uuid, ${confirm}, ${dry}) AS r`
        : kind === "planVersion"
          ? await s.tx.$queryRaw<{ r: RawResult }[]>`SELECT nexo_purge_plan_version(${id}::uuid, ${actorId}::uuid, ${confirm}, ${dry}) AS r`
          : await s.tx.$queryRaw<{ r: RawResult }[]>`SELECT nexo_purge_subscription(${id}::uuid, ${actorId}::uuid, ${confirm}, ${dry}) AS r`;
  const r = rows[0].r;
  if (r.blocked) throw new ConflictError("VERSION_IN_USE", `Esta versão tem ${r.blocked} assinatura(s). Exclua ou troque a assinatura antes.`);
  return r;
}

/** Nome que a pessoa precisa digitar: o do cliente, o do plano (versao mais recente) ou, na assinatura, o do cliente dela. */
async function expectedName(s: SystemScoped, kind: Kind, id: string): Promise<string> {
  if (kind === "client") {
    const c = await s.tx.client.findUnique({ where: { id }, select: { name: true } });
    if (c) return c.name;
  } else if (kind === "planVersion") {
    const p = await s.tx.servicePlan.findUnique({ where: { id }, select: { code: true, version: true, name: true } });
    // So versao anterior: a mais recente sai pela exclusao do plano inteiro.
    if (p && (await s.tx.servicePlan.count({ where: { code: p.code, version: { gt: p.version } } })) > 0) return p.name;
  } else if (kind === "plan") {
    const p = await s.tx.servicePlan.findUnique({ where: { id }, select: { code: true } });
    if (p) return (await s.tx.servicePlan.findFirstOrThrow({ where: { code: p.code }, orderBy: { version: "desc" }, select: { name: true } })).name;
  } else {
    const sub = await s.tx.subscription.findUnique({ where: { id }, select: { client: { select: { name: true } } } });
    if (sub) return sub.client.name;
  }
  throw new NotFoundError();
}

async function dryRun(db: Db, actor: Actor, kind: Kind, id: string): Promise<PurgePreview> {
  assertAdmin(actor);
  if (!isUuid(id)) throw new NotFoundError();
  const sys = await systemContextForAdmin(db, actor.userId);
  return withSystemScoped(db, sys, async (s) => {
    const name = await expectedName(s, kind, id);
    return { ...preview(await call(s, kind, id, actor.userId, "", true)), name };
  });
}

async function execute(db: Db, actor: Actor, kind: Kind, id: string, confirm: string): Promise<PurgeOutcome> {
  assertAdmin(actor);
  if (!isUuid(id)) throw new NotFoundError();
  const sys = await systemContextForAdmin(db, actor.userId);
  const result = await withSystemScoped(db, sys, async (s) => {
    const name = await expectedName(s, kind, id);
    if (confirm.trim() !== name.trim()) throw new DomainRuleError("CONFIRM_MISMATCH", "O nome digitado nao confere.");
    const r = await call(s, kind, id, actor.userId, confirm, false);
    await recordSystemAudit(s, {
      action: kind === "planVersion" ? "plan.version_purged" : `${kind}.purged`,
      entityType: kind === "plan" || kind === "planVersion" ? "service_plan" : kind,
      entityId: id,
      // Assinatura: o cliente continua existindo, entao o registro fica na trilha dele.
      clientId: kind === "subscription" ? r.clientId : undefined,
      diff: { removed: r.counts, ...(kind === "client" ? { usersRemoved: r.usersRemoved, usersAnonymized: r.usersAnonymized } : {}), ...(kind === "plan" ? { code: r.code, clients: r.clients?.length ?? 0 } : {}), ...(kind === "planVersion" ? { code: r.code } : {}) },
    });
    return r;
  });
  return { filesPending: await trashFiles(result.storageKeys) };
}

/** Depois de confirmada a exclusao no banco: os arquivos vao para a lixeira do armazenamento (apagados de vez pela limpeza). */
async function trashFiles(keys: string[]): Promise<number> {
  let pending = 0;
  for (const key of keys) {
    try {
      await getStorage().moveToTrash(key, new Date());
    } catch {
      pending++;
    }
  }
  if (pending > 0) console.error(`[nexo] exclusao definitiva: ${pending} arquivo(s) nao foram para a lixeira agora`);
  return pending;
}

export const previewClientPurge = (db: Db, actor: Actor, clientId: string) => dryRun(db, actor, "client", clientId);
export const purgeClient = (db: Db, actor: Actor, clientId: string, confirm: string) => execute(db, actor, "client", clientId, confirm);
export const previewPlanPurge = (db: Db, actor: Actor, planId: string) => dryRun(db, actor, "plan", planId);
export const purgePlan = (db: Db, actor: Actor, planId: string, confirm: string) => execute(db, actor, "plan", planId, confirm);
export const previewPlanVersionPurge = (db: Db, actor: Actor, planId: string) => dryRun(db, actor, "planVersion", planId);
export const purgePlanVersion = (db: Db, actor: Actor, planId: string, confirm: string) => execute(db, actor, "planVersion", planId, confirm);

// Itens avulsos de um cliente (lote 2): lembrete, reuniao, melhoria, numeros, paginas e botoes de link, cobranca e contrato.
export const ITEM_KINDS = ["reminder", "meeting", "improvement", "metric", "link_metric", "link_page", "link_button", "invoice", "contract", "content", "script"] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];
export const isItemKind = (value: string): value is ItemKind => (ITEM_KINDS as readonly string[]).includes(value);

async function itemCall(s: SystemScoped, kind: ItemKind, clientId: string, id: string, actorId: string, confirm: string, dry: boolean): Promise<RawResult> {
  try {
    const rows = await s.tx.$queryRaw<{ r: RawResult }[]>`SELECT nexo_purge_item(${kind}, ${clientId}::uuid, ${id}::uuid, ${actorId}::uuid, ${confirm}, ${dry}) AS r`;
    return rows[0].r;
  } catch (error) {
    const text = error instanceof Error ? `${error.message} ${String((error as { cause?: unknown }).cause ?? "")}` : "";
    if (text.includes("item inexistente")) throw new NotFoundError();
    if (text.includes("palavra nao confere")) throw new DomainRuleError("CONFIRM_MISMATCH", `Digite ${CONFIRM_WORD} para confirmar.`);
    throw error;
  }
}

/** Ensaio: roda a mesma exclusao e desfaz, para mostrar o que sairia. So ADMIN; o item precisa ser do cliente da tela. */
export async function previewItemPurge(db: Db, actor: Actor, ctx: TenantContext, kind: string, id: string): Promise<PurgePreview> {
  assertAdmin(actor);
  if (!isItemKind(kind) || !isUuid(id)) throw new NotFoundError();
  const sys = await systemContextForAdmin(db, actor.userId);
  return withSystemScoped(db, sys, async (s) => preview(await itemCall(s, kind, ctx.clientId, id, actor.userId, "", true)));
}

export async function purgeItem(db: Db, actor: Actor, ctx: TenantContext, kind: string, id: string, confirm: string): Promise<PurgeOutcome> {
  assertAdmin(actor);
  if (!isItemKind(kind) || !isUuid(id)) throw new NotFoundError();
  const sys = await systemContextForAdmin(db, actor.userId);
  const result = await withSystemScoped(db, sys, async (s) => {
    const r = await itemCall(s, kind, ctx.clientId, id, actor.userId, confirm, false);
    // A auditoria registra o tipo e quantas linhas sairam, nunca o titulo nem o conteudo.
    await recordSystemAudit(s, { action: `${kind}.purged`, entityType: kind, entityId: id, clientId: ctx.clientId, diff: { removed: r.counts } });
    return r;
  });
  return { filesPending: await trashFiles(result.storageKeys) };
}

/** A assinatura da URL precisa ser do cliente da URL: senao e o mesmo 404 de inexistente. */
async function assertSubscriptionOf(db: Db, ctx: TenantContext, subscriptionId: string) {
  assertCan(ctx, "subscription:manage");
  if (!isUuid(subscriptionId) || !(await withTenant(db, ctx, (s) => getSubscription(s, subscriptionId)))) throw new NotFoundError();
}

export async function previewSubscriptionPurge(db: Db, actor: Actor, ctx: TenantContext, subscriptionId: string) {
  assertAdmin(actor);
  await assertSubscriptionOf(db, ctx, subscriptionId);
  return dryRun(db, actor, "subscription", subscriptionId);
}

export async function purgeSubscription(db: Db, actor: Actor, ctx: TenantContext, subscriptionId: string, confirm: string) {
  assertAdmin(actor);
  await assertSubscriptionOf(db, ctx, subscriptionId);
  return execute(db, actor, "subscription", subscriptionId, confirm);
}
