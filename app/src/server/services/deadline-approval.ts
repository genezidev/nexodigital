import { approvalDeadlinePassed } from "@/lib/business-days";
import { todayIsoIn } from "@/lib/labels";
import type { TenantContext } from "@/server/authorization/context";
import { assertCan, can } from "@/server/authorization/permissions";
import type { Db } from "@/server/db/client";
import { withTenant, type Tx } from "@/server/db/scope";
import { ConflictError, NotFoundError } from "@/server/errors";
import { recordAudit } from "@/server/repositories/audit";
import { getClientById } from "@/server/repositories/clients";

// Aprovacao pela agencia por falta de resposta (spec 0012). So o ADMIN, so peca compartilhada que aguarda o cliente ha mais
// de 3 dias uteis. Fica marcada na peca e na auditoria; NUNCA vira uma linha em `approvals`, que e a decisao do cliente.

async function overdue(tx: Tx, clientId: string, timeZone: string, now: Date, contentId?: string): Promise<string[]> {
  const rows = await tx.content.findMany({
    where: { clientId, ...(contentId ? { id: contentId } : {}), status: "AGUARDANDO_APROVACAO", visibility: "COMPARTILHADO" },
    select: { id: true, statusSince: true, currentVersion: { select: { sentAt: true } } },
  });
  const today = todayIsoIn(timeZone, now);
  return rows.filter((r) => {
    const sent = r.currentVersion?.sentAt ?? r.statusSince;
    return !!sent && approvalDeadlinePassed(todayIsoIn(timeZone, sent), today);
  }).map((r) => r.id);
}

/** Ids das pecas que o administrador ja pode aprovar. Vazio para quem nao pode. */
export async function loadOverdueApprovals(db: Db, ctx: TenantContext, now: Date = new Date()): Promise<Set<string>> {
  if (!can(ctx, "content:approve_overdue")) return new Set();
  return withTenant(db, ctx, async (s) => {
    const client = await getClientById(s, ctx.clientId);
    return new Set(await overdue(s.tx, ctx.clientId, client?.timezone ?? "UTC", now));
  });
}

export async function approveByDeadline(db: Db, ctx: TenantContext, contentId: string, now: Date = new Date()) {
  assertCan(ctx, "content:approve_overdue");
  return withTenant(db, ctx, async (s) => {
    await s.tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`content:${contentId}`}, 0))`;
    if (!(await s.tx.content.findFirst({ where: { id: contentId, clientId: ctx.clientId }, select: { id: true } }))) throw new NotFoundError();
    const client = await getClientById(s, ctx.clientId);
    if ((await overdue(s.tx, ctx.clientId, client?.timezone ?? "UTC", now, contentId)).length === 0) {
      throw new ConflictError("DEADLINE_NOT_PASSED", "Só dá para aprovar por prazo uma peça compartilhada que aguarda o cliente há mais de 3 dias úteis.");
    }
    const { count } = await s.tx.content.updateMany({ where: { id: contentId, clientId: ctx.clientId, status: "AGUARDANDO_APROVACAO" }, data: { status: "APROVADO", approvedByDeadlineAt: now } });
    if (count !== 1) throw new ConflictError("NOT_AWAITING", "O conteúdo não está mais aguardando aprovação.");
    await recordAudit(s, { action: "content.approved_by_deadline", entityType: "content", entityId: contentId });
    return { ok: true as const };
  });
}
