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
}

export interface PurgePreview {
  name: string;
  items: { label: string; count: number }[];
  clients: { name: string; subscriptions: number }[];
}

export interface PurgeOutcome {
  /** Arquivos que nao puderam ir para a lixeira agora; a limpeza de orfaos recolhe depois. */
  filesPending: number;
}

// So o que a pessoa reconhece; tabelas de apoio (versoes de texto, vinculos, fila de e-mail) nao entram na lista.
const LABELS: [string, string][] = [
  ["subscriptions", "Assinaturas"],
  ["editorial_cycles", "Ciclos mensais"],
  ["contents", "Peças de conteúdo"],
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
];

function preview(r: RawResult): PurgePreview {
  const items = LABELS.flatMap(([key, label]) => (r.counts[key] ? [{ label, count: r.counts[key] }] : []));
  return { name: r.name, items, clients: r.clients ?? [] };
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
