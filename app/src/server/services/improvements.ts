import type { TenantContext } from "@/server/authorization/context";
import { assertCan } from "@/server/authorization/permissions";
import type { Db } from "@/server/db/client";
import { withTenant } from "@/server/db/scope";
import { canMove, isFrozen, type ImprovementCategory, type ImprovementStatus, type ImprovementVisibility } from "@/server/domain/improvement-state";
import { ConflictError, DomainRuleError, NotFoundError } from "@/server/errors";
import { recordAudit } from "@/server/repositories/audit";
import { requireHttpsLink } from "@/server/services/contracts";
import { day } from "@/server/services/metrics";
import { notify } from "@/server/services/notifications";

// Melhorias (spec 0005, P3, D-0030; spec 0011). A agencia registra (ADMIN e STAFF atribuido); so o ADMIN compartilha; o cliente
// le o que esta COMPARTILHADO e nao cancelado (RLS). Beneficio esperado e observado ficam separados; o observado so existe na concluida. Melhoria
// nao e peca: nao consome a cota do plano. Nada nasce concluido: cada status e uma decisao registrada.

const iso = (d: Date) => d.toISOString().slice(0, 10);
const clean = (v: string | null | undefined, max: number, label: string): string | null => {
  const t = v?.trim() || null;
  if (t && t.length > max) throw new DomainRuleError("TOO_LONG", `${label} pode ter até ${max} caracteres.`);
  return t;
};

export interface ImprovementInput {
  category: ImprovementCategory;
  title: string;
  description: string;
  expectedBenefit?: string | null;
  occurredOn: string;
}

export async function createImprovement(db: Db, ctx: TenantContext, input: ImprovementInput) {
  assertCan(ctx, "improvement:write");
  const title = clean(input.title, 160, "O título");
  const description = clean(input.description, 2000, "A descrição");
  if (!title) throw new DomainRuleError("TITLE_REQUIRED", "Informe o título da melhoria.");
  if (!description) throw new DomainRuleError("DESCRIPTION_REQUIRED", "Descreva o que foi ou será feito.");
  const expectedBenefit = clean(input.expectedBenefit, 1000, "O benefício esperado");
  const occurredOn = day(input.occurredOn);
  return withTenant(db, ctx, async (s) => {
    const i = await s.tx.improvement.create({ data: { clientId: ctx.clientId, category: input.category, title, description, expectedBenefit, occurredOn, createdById: ctx.userId, updatedById: ctx.userId } });
    await recordAudit(s, { action: "improvement.created", entityType: "improvement", entityId: i.id, diff: { category: input.category } });
    return { id: i.id };
  });
}

async function load(s: { tx: import("@/server/db/scope").Tx; ctx: TenantContext }, id: string) {
  const i = await s.tx.improvement.findFirst({ where: { id, clientId: s.ctx.clientId } });
  if (!i) throw new NotFoundError();
  return i;
}

/** Edita texto e data. Concluida e compartilhada nao se edita (deixe de compartilhar para corrigir). O beneficio observado so na concluida. */
export async function editImprovement(db: Db, ctx: TenantContext, id: string, input: { title: string; description: string; expectedBenefit?: string | null; observedBenefit?: string | null; occurredOn: string }) {
  assertCan(ctx, "improvement:write");
  const title = clean(input.title, 160, "O título");
  const description = clean(input.description, 2000, "A descrição");
  if (!title) throw new DomainRuleError("TITLE_REQUIRED", "Informe o título da melhoria.");
  if (!description) throw new DomainRuleError("DESCRIPTION_REQUIRED", "Descreva o que foi ou será feito.");
  const expectedBenefit = clean(input.expectedBenefit, 1000, "O benefício esperado");
  const observedBenefit = clean(input.observedBenefit, 1000, "O benefício observado");
  return withTenant(db, ctx, async (s) => {
    const cur = await load(s, id);
    if (isFrozen({ status: cur.status as ImprovementStatus, visibility: cur.visibility as ImprovementVisibility })) {
      throw new ConflictError("FROZEN", "Esta melhoria está concluída e compartilhada com o cliente. Deixe de compartilhar para corrigir.");
    }
    if (observedBenefit && cur.status !== "CONCLUIDA") throw new DomainRuleError("OBSERVED_ONLY_WHEN_DONE", "O benefício observado só existe depois de concluir a melhoria.");
    await s.tx.improvement.update({ where: { id }, data: { title, description, expectedBenefit, observedBenefit: cur.status === "CONCLUIDA" ? observedBenefit : null, occurredOn: day(input.occurredOn), updatedById: ctx.userId, updatedAt: new Date() } });
    await recordAudit(s, { action: "improvement.edited", entityType: "improvement", entityId: id });
    return { ok: true as const };
  });
}

async function maybeNotifyShared(s: { tx: import("@/server/db/scope").Tx; ctx: TenantContext }, i: { id: string; title: string; status: string; visibility: string }) {
  if (i.status !== "CANCELADA" && i.visibility === "COMPARTILHADO") {
    await notify(s.tx, { clientId: s.ctx.clientId, audience: "CLIENT_ALL", type: "IMPROVEMENT_SHARED", target: { kind: "improvement", id: i.id }, detail: i.title });
  }
}

/** Troca o status pela maquina. Concluir pode trazer o beneficio observado (opcional). Nao ha concluir em lote nem por padrao. */
export async function setImprovementStatus(db: Db, ctx: TenantContext, id: string, input: { to: ImprovementStatus; observedBenefit?: string | null }) {
  assertCan(ctx, "improvement:write");
  const observed = clean(input.observedBenefit, 1000, "O benefício observado");
  return withTenant(db, ctx, async (s) => {
    const cur = await load(s, id);
    if (!canMove(cur.status as ImprovementStatus, input.to)) throw new ConflictError("INVALID_TRANSITION", "Essa mudança de situação não é permitida.");
    if (observed && input.to !== "CONCLUIDA") throw new DomainRuleError("OBSERVED_ONLY_WHEN_DONE", "O benefício observado só existe ao concluir.");
    const done = input.to === "CONCLUIDA";
    const updated = await s.tx.improvement.update({
      where: { id },
      data: { status: input.to, completedAt: done ? new Date() : null, observedBenefit: done ? observed : null, updatedById: ctx.userId, updatedAt: new Date() },
    });
    await recordAudit(s, { action: "improvement.status_changed", entityType: "improvement", entityId: id, diff: { from: cur.status, to: input.to } });
    // Ja compartilhada: o cliente so e avisado de novo quando ela fica concluida.
    if (done) await maybeNotifyShared(s, updated);
    return { status: updated.status };
  });
}

export async function addImprovementEvidence(db: Db, ctx: TenantContext, id: string, input: { url: string; label?: string | null }) {
  assertCan(ctx, "improvement:write");
  const url = requireHttpsLink(input.url, "O link da evidência");
  if (!url) throw new DomainRuleError("INVALID_LINK", "Informe o link da evidência.");
  const label = clean(input.label, 120, "O nome da evidência");
  return withTenant(db, ctx, async (s) => {
    const cur = await load(s, id);
    if (cur.status === "CANCELADA") throw new ConflictError("CANCELLED", "Melhoria cancelada não recebe evidência.");
    if (await s.tx.improvementEvidence.findFirst({ where: { clientId: ctx.clientId, improvementId: id, url }, select: { id: true } })) throw new ConflictError("EVIDENCE_EXISTS", "Esse link já está nas evidências.");
    const e = await s.tx.improvementEvidence.create({ data: { clientId: ctx.clientId, improvementId: id, url, label, createdById: ctx.userId } });
    await recordAudit(s, { action: "improvement.evidence_added", entityType: "improvement", entityId: id });
    return { id: e.id };
  });
}

/** So o ADMIN. Compartilhar ja mostra a melhoria ao cliente, com a situacao dela. */
export async function setImprovementVisibility(db: Db, ctx: TenantContext, id: string, visibility: ImprovementVisibility) {
  assertCan(ctx, "improvement:share");
  return withTenant(db, ctx, async (s) => {
    const cur = await load(s, id);
    if (cur.status === "CANCELADA" && visibility === "COMPARTILHADO") throw new ConflictError("CANCELLED", "Melhoria cancelada não é compartilhada.");
    if (cur.visibility === visibility) return { visibility };
    const updated = await s.tx.improvement.update({ where: { id }, data: { visibility, updatedById: ctx.userId, updatedAt: new Date() } });
    await recordAudit(s, { action: visibility === "COMPARTILHADO" ? "improvement.shared" : "improvement.unshared", entityType: "improvement", entityId: id });
    await maybeNotifyShared(s, updated);
    return { visibility };
  });
}

export interface ImprovementDto {
  id: string;
  category: ImprovementCategory;
  title: string;
  description: string;
  expectedBenefit: string | null;
  observedBenefit: string | null;
  occurredOn: string;
  status: ImprovementStatus;
  visibility: ImprovementVisibility;
  completedAt: string | null;
  evidence: { id: string; url: string; label: string | null }[];
}

/** Agencia: todas. Cliente: a RLS entrega so as compartilhadas e nao canceladas (e as evidencias delas). */
export async function loadImprovements(db: Db, ctx: TenantContext): Promise<ImprovementDto[]> {
  assertCan(ctx, "improvement:read");
  return withTenant(db, ctx, async (s) => {
    const rows = await s.tx.improvement.findMany({ where: { clientId: ctx.clientId }, orderBy: [{ occurredOn: "desc" }, { createdAt: "desc" }], take: 500, include: { evidence: { orderBy: { createdAt: "asc" } } } });
    return rows.map((r) => ({
      id: r.id,
      category: r.category as ImprovementCategory,
      title: r.title,
      description: r.description,
      expectedBenefit: r.expectedBenefit,
      observedBenefit: r.observedBenefit,
      occurredOn: iso(r.occurredOn),
      status: r.status as ImprovementStatus,
      visibility: r.visibility as ImprovementVisibility,
      completedAt: r.completedAt ? r.completedAt.toISOString() : null,
      evidence: r.evidence.map((e) => ({ id: e.id, url: e.url, label: e.label })),
    }));
  });
}
