import type { ReportKind } from "@/generated/prisma/enums";
import type { TenantContext } from "@/server/authorization/context";
import { assertCan, can } from "@/server/authorization/permissions";
import type { Db } from "@/server/db/client";
import { withTenant } from "@/server/db/scope";
import { ConflictError, DomainRuleError, NotFoundError } from "@/server/errors";
import { recordAudit } from "@/server/repositories/audit";
import { getCycleProgress } from "@/server/services/planning";
import { requireHttpsLink } from "@/server/services/contracts";
import { notify } from "@/server/services/notifications";

// Relatorios (spec 0004, P3): rascunho pela agencia (ADMIN e STAFF atribuido), publicacao SO do ADMIN, publicado e retrato
// IMUTAVEL (gatilho no banco); correcao = nova versao. O cliente (dono e colaborador) so ve o PUBLICADO (RLS).

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export interface ReportContent {
  periodStart: string;
  periodEnd: string;
  summary: string;
  highlights?: string | null;
  limitations?: string | null;
  learnings?: string | null;
  nextSteps?: string | null;
  documentUrl?: string | null;
}

function checkContent(c: ReportContent) {
  if (c.periodEnd < c.periodStart) throw new DomainRuleError("INVALID_PERIOD", "O fim do periodo nao pode ser antes do inicio.");
  if (!c.summary.trim()) throw new DomainRuleError("SUMMARY_REQUIRED", "Escreva o resumo executivo.");
}

export async function createReport(db: Db, ctx: TenantContext, input: { kind: ReportKind; title: string } & ReportContent) {
  assertCan(ctx, "report:write");
  checkContent(input);
  const documentUrl = requireHttpsLink(input.documentUrl, "O link do PDF");
  return withTenant(db, ctx, async (s) => {
    const r = await s.tx.report.create({ data: { clientId: ctx.clientId, kind: input.kind, title: input.title.trim(), createdById: ctx.userId } });
    const v = await s.tx.reportVersion.create({ data: versionData(ctx, r.id, 1, input, documentUrl) });
    await recordAudit(s, { action: "report.created", entityType: "report", entityId: r.id, diff: { kind: r.kind } });
    return { reportId: r.id, versionId: v.id };
  });
}

function versionData(ctx: TenantContext, reportId: string, number: number, c: ReportContent, documentUrl: string | null) {
  return {
    clientId: ctx.clientId,
    reportId,
    number,
    periodStart: new Date(`${c.periodStart}T00:00:00Z`),
    periodEnd: new Date(`${c.periodEnd}T00:00:00Z`),
    summary: c.summary.trim(),
    highlights: c.highlights?.trim() || null,
    limitations: c.limitations?.trim() || null,
    learnings: c.learnings?.trim() || null,
    nextSteps: c.nextSteps?.trim() || null,
    documentUrl,
    createdById: ctx.userId,
  };
}

/** Nova versao a partir da mais recente (correcao de relatorio publicado): nasce rascunho; so uma por vez. */
export async function startNewReportVersion(db: Db, ctx: TenantContext, reportId: string) {
  assertCan(ctx, "report:write");
  return withTenant(db, ctx, async (s) => {
    const versions = await s.tx.reportVersion.findMany({ where: { reportId, clientId: ctx.clientId }, orderBy: { number: "desc" } });
    if (versions.length === 0) throw new NotFoundError();
    if (versions.some((v) => v.status === "RASCUNHO")) throw new ConflictError("DRAFT_EXISTS", "Ja existe um rascunho deste relatorio.");
    const base = versions[0];
    const v = await s.tx.reportVersion.create({
      data: {
        clientId: ctx.clientId,
        reportId,
        number: base.number + 1,
        periodStart: base.periodStart,
        periodEnd: base.periodEnd,
        summary: base.summary,
        highlights: base.highlights,
        limitations: base.limitations,
        learnings: base.learnings,
        nextSteps: base.nextSteps,
        documentUrl: base.documentUrl,
        createdById: ctx.userId,
      },
    });
    await recordAudit(s, { action: "report.version_started", entityType: "report", entityId: reportId, diff: { number: v.number } });
    return { versionId: v.id, number: v.number };
  });
}

export async function editReportDraft(db: Db, ctx: TenantContext, versionId: string, input: ReportContent) {
  assertCan(ctx, "report:write");
  checkContent(input);
  const documentUrl = requireHttpsLink(input.documentUrl, "O link do PDF");
  return withTenant(db, ctx, async (s) => {
    const v = await s.tx.reportVersion.findFirst({ where: { id: versionId, clientId: ctx.clientId } });
    if (!v) throw new NotFoundError();
    if (v.status !== "RASCUNHO") throw new ConflictError("NOT_DRAFT", "Relatorio publicado nao se edita: crie uma nova versao.");
    await s.tx.reportVersion.updateMany({
      where: { id: versionId, clientId: ctx.clientId },
      data: {
        periodStart: new Date(`${input.periodStart}T00:00:00Z`),
        periodEnd: new Date(`${input.periodEnd}T00:00:00Z`),
        summary: input.summary.trim(),
        highlights: input.highlights?.trim() || null,
        limitations: input.limitations?.trim() || null,
        learnings: input.learnings?.trim() || null,
        nextSteps: input.nextSteps?.trim() || null,
        documentUrl,
      },
    });
    await recordAudit(s, { action: "report.draft_updated", entityType: "report", entityId: v.reportId, diff: { number: v.number } });
    return { versionId };
  });
}

/** Publica (so ADMIN): guarda o retrato do progresso do mes, substitui a versao publicada anterior e avisa o cliente. */
export async function publishReportVersion(db: Db, ctx: TenantContext, versionId: string, now: Date = new Date()) {
  assertCan(ctx, "report:publish");
  // Retrato das entregas do periodo (planejado x realizado), calculado ANTES da transacao de publicacao.
  const draft = await withTenant(db, ctx, (s) => s.tx.reportVersion.findFirst({ where: { id: versionId, clientId: ctx.clientId } }));
  if (!draft) throw new NotFoundError();
  let deliverySnapshot: Record<string, number> | null = null;
  const cycle = await withTenant(db, ctx, (s) => s.tx.editorialCycle.findFirst({ where: { clientId: ctx.clientId, year: draft.periodStart.getUTCFullYear(), month: draft.periodStart.getUTCMonth() + 1 }, select: { id: true } }));
  if (cycle) {
    const p = await getCycleProgress(db, ctx, cycle.id);
    deliverySnapshot = Object.fromEntries(Object.entries({ quota: p.quota, planned: p.planned, produced: p.produced, approved: p.approved, published: p.published, percent: p.percent }).filter(([, v]) => typeof v === "number")) as Record<string, number>;
  }
  return withTenant(db, ctx, async (s) => {
    const v = await s.tx.reportVersion.findFirst({ where: { id: versionId, clientId: ctx.clientId } });
    if (!v) throw new NotFoundError();
    if (v.status !== "RASCUNHO") throw new ConflictError("NOT_DRAFT", "Esta versao ja foi publicada.");
    const report = await s.tx.report.findFirst({ where: { id: v.reportId, clientId: ctx.clientId } });
    if (!report) throw new NotFoundError();
    await s.tx.reportVersion.updateMany({ where: { reportId: v.reportId, clientId: ctx.clientId, status: "PUBLICADA" }, data: { status: "SUBSTITUIDA" } });
    await s.tx.reportVersion.updateMany({ where: { id: versionId, clientId: ctx.clientId }, data: { status: "PUBLICADA", publishedAt: now, publishedById: ctx.userId, deliverySnapshot: deliverySnapshot ?? undefined } });
    await recordAudit(s, { action: "report.published", entityType: "report", entityId: report.id, diff: { number: v.number, kind: report.kind, hasSnapshot: deliverySnapshot !== null } });
    await notify(s.tx, { clientId: ctx.clientId, audience: "CLIENT_ALL", type: "REPORT_PUBLISHED", excludeUserId: ctx.userId, target: { kind: "report", id: report.id }, detail: report.title });
    return { reportId: report.id, versionId, number: v.number };
  });
}

export interface ReportDto {
  id: string;
  kind: ReportKind;
  title: string;
  /** Versao que o chamador enxerga como atual: a PUBLICADA (cliente) ou a mais recente (agencia). */
  current: {
    id: string;
    number: number;
    status: string;
    periodStart: string;
    periodEnd: string;
    summary: string;
    highlights: string | null;
    limitations: string | null;
    learnings: string | null;
    nextSteps: string | null;
    documentUrl: string | null;
    deliverySnapshot: Record<string, number> | null;
    publishedAt: string | null;
  };
  versions: { id: string; number: number; status: string; publishedAt: string | null }[];
}

export async function listReports(db: Db, ctx: TenantContext): Promise<ReportDto[]> {
  assertCan(ctx, "report:read");
  const agency = can(ctx, "report:write");
  return withTenant(db, ctx, async (s) => {
    const rows = await s.tx.report.findMany({ where: { clientId: ctx.clientId }, orderBy: [{ createdAt: "desc" }, { id: "asc" }], include: { versions: { orderBy: { number: "desc" } } } });
    const out: ReportDto[] = [];
    for (const r of rows) {
      const cur = agency ? r.versions[0] : r.versions.find((v) => v.status === "PUBLICADA");
      if (!cur) continue;
      out.push({
        id: r.id,
        kind: r.kind,
        title: r.title,
        current: {
          id: cur.id,
          number: cur.number,
          status: cur.status,
          periodStart: iso(cur.periodStart)!,
          periodEnd: iso(cur.periodEnd)!,
          summary: cur.summary,
          highlights: cur.highlights,
          limitations: cur.limitations,
          learnings: cur.learnings,
          nextSteps: cur.nextSteps,
          documentUrl: cur.documentUrl,
          deliverySnapshot: (cur.deliverySnapshot as Record<string, number> | null) ?? null,
          publishedAt: cur.publishedAt ? cur.publishedAt.toISOString() : null,
        },
        versions: r.versions.map((v) => ({ id: v.id, number: v.number, status: v.status, publishedAt: v.publishedAt ? v.publishedAt.toISOString() : null })),
      });
    }
    return out;
  });
}

export async function getReport(db: Db, ctx: TenantContext, reportId: string): Promise<ReportDto> {
  const all = await listReports(db, ctx);
  const found = all.find((r) => r.id === reportId);
  if (!found) throw new NotFoundError();
  return found;
}
