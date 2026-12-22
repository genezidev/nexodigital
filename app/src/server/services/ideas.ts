import type { Prisma } from "@/generated/prisma/client";
import type { IdeaFilters, IdeaFormat } from "@/lib/ideas";
import { instagramPostUrl } from "@/lib/instagram";
import type { TenantContext } from "@/server/authorization/context";
import { assertCan, can } from "@/server/authorization/permissions";
import type { Db } from "@/server/db/client";
import { withTenant, type Tx } from "@/server/db/scope";
import { ConflictError, DomainRuleError, ForbiddenError, NotFoundError } from "@/server/errors";
import { recordAudit } from "@/server/repositories/audit";

// Banco de ideias (spec 0012): agencia e cliente guardam links do Instagram. A agencia mexe em todas e marca as usadas; o cliente
// so edita e exclui as que ele cadastrou e que ainda nao foram usadas (a RLS repete a regra).

export interface IdeaInput {
  url: string;
  title: string;
  format: IdeaFormat;
  cycleId?: string | null;
  note?: string | null;
}

const isAgency = (ctx: TenantContext) => ctx.globalRole === "ADMIN" || ctx.memberRole === "STAFF";
const canChange = (ctx: TenantContext, i: { createdById: string; usedAt: Date | null }) => isAgency(ctx) || (i.createdById === ctx.userId && !i.usedAt);

async function values(tx: Tx, clientId: string, input: IdeaInput) {
  const url = instagramPostUrl(input.url);
  if (!url) throw new DomainRuleError("IDEA_LINK", "Use o link de um post ou Reel do Instagram (começa com https://www.instagram.com/).");
  const title = input.title.trim();
  if (!title || title.length > 160) throw new DomainRuleError("TITLE_REQUIRED", "Informe um título com até 160 caracteres.");
  if (input.cycleId && !(await tx.editorialCycle.findFirst({ where: { id: input.cycleId, clientId }, select: { id: true } }))) throw new NotFoundError();
  return { url, title, format: input.format, cycleId: input.cycleId ?? null, note: input.note?.trim() || null };
}

async function assertNewLink(tx: Tx, clientId: string, url: string, exceptId?: string) {
  if (await tx.contentIdea.findFirst({ where: { clientId, url, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } })) {
    throw new ConflictError("IDEA_DUPLICATE", "Este link já está no banco de ideias.");
  }
}

export async function createIdea(db: Db, ctx: TenantContext, input: IdeaInput) {
  assertCan(ctx, "idea:write");
  return withTenant(db, ctx, async (s) => {
    const data = await values(s.tx, ctx.clientId, input);
    await assertNewLink(s.tx, ctx.clientId, data.url);
    const idea = await s.tx.contentIdea.create({ data: { ...data, clientId: ctx.clientId, createdById: ctx.userId, createdBySide: isAgency(ctx) ? "AGENCY" : "CLIENT" }, select: { id: true } });
    await recordAudit(s, { action: "idea.created", entityType: "idea", entityId: idea.id });
    return { id: idea.id };
  });
}

async function loadChangeable(tx: Tx, ctx: TenantContext, id: string) {
  const idea = await tx.contentIdea.findFirst({ where: { id, clientId: ctx.clientId } });
  if (!idea) throw new NotFoundError();
  if (!canChange(ctx, idea)) throw new ForbiddenError();
  return idea;
}

export async function editIdea(db: Db, ctx: TenantContext, id: string, input: IdeaInput) {
  assertCan(ctx, "idea:write");
  return withTenant(db, ctx, async (s) => {
    await loadChangeable(s.tx, ctx, id);
    const data = await values(s.tx, ctx.clientId, input);
    await assertNewLink(s.tx, ctx.clientId, data.url, id);
    await s.tx.contentIdea.update({ where: { id }, data: { ...data, updatedAt: new Date() } });
    await recordAudit(s, { action: "idea.edited", entityType: "idea", entityId: id });
    return { ok: true as const };
  });
}

export async function deleteIdea(db: Db, ctx: TenantContext, id: string) {
  assertCan(ctx, "idea:write");
  return withTenant(db, ctx, async (s) => {
    await loadChangeable(s.tx, ctx, id);
    await s.tx.contentIdea.delete({ where: { id } });
    await recordAudit(s, { action: "idea.deleted", entityType: "idea", entityId: id });
    return { ok: true as const };
  });
}

export async function setIdeaUsed(db: Db, ctx: TenantContext, id: string, input: { used: boolean; contentId?: string | null }) {
  assertCan(ctx, "idea:use");
  return withTenant(db, ctx, async (s) => {
    const idea = await s.tx.contentIdea.findFirst({ where: { id, clientId: ctx.clientId }, select: { usedAt: true } });
    if (!idea) throw new NotFoundError();
    const contentId = input.used ? (input.contentId ?? null) : null;
    if (contentId && !(await s.tx.content.findFirst({ where: { id: contentId, clientId: ctx.clientId }, select: { id: true } }))) throw new NotFoundError();
    await s.tx.contentIdea.update({ where: { id }, data: { usedAt: input.used ? (idea.usedAt ?? new Date()) : null, contentId, updatedAt: new Date() } });
    await recordAudit(s, { action: input.used ? "idea.used" : "idea.unused", entityType: "idea", entityId: id });
    return { ok: true as const };
  });
}

export async function pageIdeas(db: Db, ctx: TenantContext, q: IdeaFilters & { pageSize: number }) {
  assertCan(ctx, "idea:read");
  const where: Prisma.ContentIdeaWhereInput = {
    clientId: ctx.clientId,
    ...(q.status ? { usedAt: q.status === "usada" ? { not: null } : null } : {}),
    ...(q.format ? { format: q.format } : {}),
    ...(q.cycleId ? { cycleId: q.cycleId } : {}),
    ...(q.by ? { createdBySide: q.by } : {}),
    ...(q.q ? { OR: [{ title: { contains: q.q, mode: "insensitive" } }, { note: { contains: q.q, mode: "insensitive" } }] } : {}),
  };
  return withTenant(db, ctx, async (s) => {
    const total = await s.tx.contentIdea.count({ where });
    const rows = await s.tx.contentIdea.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "asc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize });
    // O titulo da peca ligada so aparece para quem enxerga a peca (a RLS esconde a interna do cliente).
    const ids = rows.flatMap((r) => (r.contentId ? [r.contentId] : []));
    const linked = ids.length ? await s.tx.content.findMany({ where: { clientId: ctx.clientId, id: { in: ids }, ...(isAgency(ctx) ? {} : { visibility: "COMPARTILHADO" }) }, select: { id: true, title: true } }) : [];
    const titles = new Map(linked.map((c) => [c.id, c.title]));
    const write = can(ctx, "idea:write");
    return {
      total,
      items: rows.map((r) => ({
        id: r.id,
        url: r.url,
        title: r.title,
        format: r.format as IdeaFormat,
        cycleId: r.cycleId,
        note: r.note,
        used: !!r.usedAt,
        contentId: r.contentId && titles.has(r.contentId) ? r.contentId : null,
        contentTitle: r.contentId ? (titles.get(r.contentId) ?? null) : null,
        byAgency: r.createdBySide === "AGENCY",
        mine: r.createdById === ctx.userId,
        canChange: write && canChange(ctx, r),
      })),
    };
  });
}
export type IdeaItem = Awaited<ReturnType<typeof pageIdeas>>["items"][number];
