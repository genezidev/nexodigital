import type { TenantContext } from "@/server/authorization/context";
import { assertCan } from "@/server/authorization/permissions";
import type { Db } from "@/server/db/client";
import { withTenant, type Scoped } from "@/server/db/scope";
import { buildCards, type MetricCard, type MetricPoint } from "@/server/domain/metrics";
import { ConflictError, DomainRuleError, NotFoundError } from "@/server/errors";
import { recordAudit } from "@/server/repositories/audit";
import { requireHttpsLink } from "@/server/services/contracts";
import { day, today } from "@/server/services/metrics";

// Central de links (spec 0005, P2, D-0030). Cadastro MANUAL: nao ha API de terceiros nem leitura automatica, e o servidor nunca
// acessa o endereco cadastrado. Mesmas regras dos indicadores: a agencia escreve rascunho, so o ADMIN publica, o cliente le so o
// publicado (RLS), valor imutavel (revisao = nova linha), ausente = sem linha. Clique nao e lead nem venda.

export const LINK_METRICS = [
  { key: "VISITAS", label: "Visitas à página", definition: "Quantas vezes a página de links foi aberta no período." },
  { key: "CLIQUES", label: "Cliques", definition: "Cliques registrados pela ferramenta de links. Clique não é lead nem venda." },
] as const;
export type LinkMetricKey = (typeof LINK_METRICS)[number]["key"];
export const linkMetricLabel = (key: string) => LINK_METRICS.find((m) => m.key === key)?.label ?? key;

const UTM = /^[A-Za-z0-9_.-]{1,60}$/;
const iso = (d: Date) => d.toISOString().slice(0, 10);

// ---------- Paginas e botoes ----------

export async function createLinkPage(db: Db, ctx: TenantContext, input: { title: string; url: string }) {
  assertCan(ctx, "link:write");
  const title = input.title.trim();
  if (!title || title.length > 120) throw new DomainRuleError("INVALID_TITLE", "Informe o nome da página (até 120 caracteres).");
  const url = requireHttpsLink(input.url, "O endereço da página");
  if (!url) throw new DomainRuleError("INVALID_LINK", "Informe o endereço da página.");
  return withTenant(db, ctx, async (s) => {
    if (await s.tx.linkPage.findFirst({ where: { clientId: ctx.clientId, url }, select: { id: true } })) throw new ConflictError("PAGE_EXISTS", "Essa página já está cadastrada.");
    const p = await s.tx.linkPage.create({ data: { clientId: ctx.clientId, title, url, createdById: ctx.userId } });
    await recordAudit(s, { action: "link_page.created", entityType: "link_page", entityId: p.id });
    return { id: p.id };
  });
}

export interface LinkButtonInput {
  pageId: string;
  label: string;
  destinationUrl: string;
  origin?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
}

export async function createLinkButton(db: Db, ctx: TenantContext, input: LinkButtonInput) {
  assertCan(ctx, "link:write");
  const label = input.label.trim();
  if (!label || label.length > 80) throw new DomainRuleError("INVALID_LABEL", "Informe o nome do botão (até 80 caracteres).");
  const destinationUrl = requireHttpsLink(input.destinationUrl, "O destino");
  if (!destinationUrl) throw new DomainRuleError("INVALID_LINK", "Informe o destino do botão.");
  const origin = input.origin?.trim() || null;
  if (origin && origin.length > 80) throw new DomainRuleError("INVALID_ORIGIN", "A origem pode ter até 80 caracteres.");
  const utm = (v: string | null | undefined, name: string) => {
    const t = v?.trim() || null;
    if (t && !UTM.test(t)) throw new DomainRuleError("INVALID_UTM", `${name} aceita letras, números, ponto, hífen e sublinhado (até 60).`);
    return t;
  };
  const utmSource = utm(input.utmSource, "utm_source");
  const utmMedium = utm(input.utmMedium, "utm_medium");
  const utmCampaign = utm(input.utmCampaign, "utm_campaign");
  return withTenant(db, ctx, async (s) => {
    await requirePage(s, input.pageId);
    if (await s.tx.linkButton.findFirst({ where: { clientId: ctx.clientId, pageId: input.pageId, label }, select: { id: true } })) throw new ConflictError("BUTTON_EXISTS", "Já existe um botão com esse nome nesta página.");
    const b = await s.tx.linkButton.create({ data: { clientId: ctx.clientId, pageId: input.pageId, label, destinationUrl, origin, utmSource, utmMedium, utmCampaign, createdById: ctx.userId } });
    await recordAudit(s, { action: "link_button.created", entityType: "link_button", entityId: b.id });
    return { id: b.id };
  });
}

export async function setLinkActive(db: Db, ctx: TenantContext, input: { kind: "page" | "button"; id: string; active: boolean }) {
  assertCan(ctx, "link:write");
  return withTenant(db, ctx, async (s) => {
    const r =
      input.kind === "page"
        ? await s.tx.linkPage.updateMany({ where: { id: input.id, clientId: ctx.clientId }, data: { active: input.active } })
        : await s.tx.linkButton.updateMany({ where: { id: input.id, clientId: ctx.clientId }, data: { active: input.active } });
    if (r.count === 0) throw new NotFoundError();
    await recordAudit(s, { action: input.active ? `link_${input.kind}.activated` : `link_${input.kind}.deactivated`, entityType: `link_${input.kind}`, entityId: input.id });
    return { ok: true as const };
  });
}

async function requirePage(s: Scoped, pageId: string) {
  const p = await s.tx.linkPage.findFirst({ where: { id: pageId, clientId: s.ctx.clientId }, select: { id: true, active: true } });
  if (!p) throw new NotFoundError();
  if (!p.active) throw new DomainRuleError("PAGE_INACTIVE", "Essa página está desativada.");
  return p;
}

// ---------- Numeros ----------

export interface RecordLinkMetricInput {
  pageId: string;
  buttonId?: string | null;
  metricKey: LinkMetricKey;
  periodStart: string;
  periodEnd: string;
  value: number;
  source: string;
  evidenceUrl?: string | null;
  note?: string | null;
}

/** Mesma chave e mesmo valor: nada muda. Valor diferente: a atual deixa de ser atual e entra a revisao seguinte. */
export async function recordLinkMetric(db: Db, ctx: TenantContext, input: RecordLinkMetricInput) {
  assertCan(ctx, "link:write");
  if (!LINK_METRICS.some((m) => m.key === input.metricKey)) throw new DomainRuleError("UNKNOWN_METRIC", "Métrica desconhecida.");
  if (!Number.isInteger(input.value) || input.value < 0 || input.value > 2_000_000_000) throw new DomainRuleError("INVALID_VALUE", "O valor precisa ser um número inteiro, zero ou maior.");
  const source = input.source.trim();
  if (!source || source.length > 80) throw new DomainRuleError("SOURCE_REQUIRED", "Informe a fonte do número (até 80 caracteres).");
  if (input.metricKey === "VISITAS" && input.buttonId) throw new DomainRuleError("VISITS_PAGE_ONLY", "Visitas valem para a página inteira, não para um botão.");
  const evidenceUrl = requireHttpsLink(input.evidenceUrl, "O link da evidência");
  return withTenant(db, ctx, async (s) => {
    await requirePage(s, input.pageId);
    const buttonId = input.buttonId ?? null;
    if (buttonId && !(await s.tx.linkButton.findFirst({ where: { id: buttonId, clientId: ctx.clientId, pageId: input.pageId, active: true }, select: { id: true } }))) throw new NotFoundError();
    const t = await today(s);
    const start = day(input.periodStart);
    const end = day(input.periodEnd);
    if (input.periodEnd < input.periodStart) throw new DomainRuleError("INVALID_PERIOD", "O fim do período não pode ser antes do início.");
    if (input.periodEnd > t) throw new DomainRuleError("FUTURE_PERIOD", "O período não pode terminar no futuro.");
    const current = await s.tx.linkMetric.findFirst({ where: { clientId: ctx.clientId, pageId: input.pageId, buttonId, metricKey: input.metricKey, periodStart: start, periodEnd: end, source, isCurrent: true } });
    if (current && current.value === input.value) return { outcome: "IGUAL" as const };
    if (current) await s.tx.linkMetric.update({ where: { id: current.id }, data: { isCurrent: false } });
    await s.tx.linkMetric.create({
      data: { clientId: ctx.clientId, pageId: input.pageId, buttonId, metricKey: input.metricKey, periodStart: start, periodEnd: end, value: input.value, source, evidenceUrl, note: input.note?.trim() || null, revision: current ? current.revision + 1 : 1, supersedesId: current?.id ?? null, createdById: ctx.userId },
    });
    const outcome = current ? ("REVISADO" as const) : ("CRIADO" as const);
    await recordAudit(s, { action: outcome === "REVISADO" ? "link_metric.revised" : "link_metric.recorded", entityType: "link_page", entityId: input.pageId, diff: { metric: input.metricKey, period: `${input.periodStart}..${input.periodEnd}` } });
    return { outcome };
  });
}

/** So o ADMIN. Publica os numeros ATUAIS ainda nao publicados cujo periodo termina dentro de [de, ate]. */
export async function publishLinkMetrics(db: Db, ctx: TenantContext, input: { from: string; to: string }) {
  assertCan(ctx, "link:publish");
  const from = day(input.from);
  const to = day(input.to);
  if (input.to < input.from) throw new DomainRuleError("INVALID_PERIOD", "O fim não pode ser antes do início.");
  return withTenant(db, ctx, async (s) => {
    const r = await s.tx.linkMetric.updateMany({
      where: { clientId: ctx.clientId, isCurrent: true, publishedAt: null, periodEnd: { gte: from, lte: to } },
      data: { publishedAt: new Date(), publishedById: ctx.userId },
    });
    if (r.count === 0) throw new DomainRuleError("NOTHING_TO_PUBLISH", "Não há números novos para publicar nesse período.");
    await recordAudit(s, { action: "link_metric.published", entityType: "link_metric", entityId: ctx.clientId, diff: { from: input.from, to: input.to, count: r.count } });
    return { published: r.count };
  });
}

// ---------- Leitura ----------

export interface LinkRowOut {
  id: string;
  pageId: string;
  buttonId: string | null;
  metricKey: string;
  periodStart: string;
  periodEnd: string;
  value: number;
  source: string;
  evidenceUrl: string | null;
  note: string | null;
  revision: number;
  published: boolean;
}

export interface ClickRate {
  pageId: string;
  periodStart: string;
  periodEnd: string;
  source: string;
  clicks: number;
  visits: number;
  percent: number;
}

/** Agencia: tudo que e atual (rascunho e publicado). Cliente: so o publicado, na ultima revisao publicada de cada periodo. */
export async function loadLinks(db: Db, ctx: TenantContext) {
  assertCan(ctx, "link:read");
  const agency = ctx.globalRole === "ADMIN" || ctx.memberRole === "STAFF";
  return withTenant(db, ctx, async (s) => {
    const [pages, buttons, metrics] = await Promise.all([
      s.tx.linkPage.findMany({ where: { clientId: ctx.clientId }, orderBy: [{ active: "desc" }, { title: "asc" }] }),
      s.tx.linkButton.findMany({ where: { clientId: ctx.clientId }, orderBy: [{ active: "desc" }, { label: "asc" }] }),
      s.tx.linkMetric.findMany({ where: { clientId: ctx.clientId, ...(agency ? { isCurrent: true } : {}) }, orderBy: [{ periodEnd: "desc" }, { revision: "desc" }], take: 2000 }),
    ]);
    let rows: LinkRowOut[] = metrics.map((m) => ({ id: m.id, pageId: m.pageId, buttonId: m.buttonId, metricKey: m.metricKey, periodStart: iso(m.periodStart), periodEnd: iso(m.periodEnd), value: m.value, source: m.source, evidenceUrl: m.evidenceUrl, note: m.note, revision: m.revision, published: m.publishedAt !== null }));
    if (!agency) {
      const seen = new Set<string>();
      rows = rows.filter((r) => {
        const k = `${r.pageId}|${r.buttonId}|${r.metricKey}|${r.source}|${r.periodStart}|${r.periodEnd}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    }
    const point = (r: LinkRowOut): MetricPoint => ({ accountId: `${r.pageId}:${r.buttonId ?? "pagina"}`, metricKey: r.metricKey, source: r.source, origin: "TOTAL", periodStart: r.periodStart, periodEnd: r.periodEnd, value: r.value });
    const cards: MetricCard[] = buildCards(rows.map(point));
    // Taxa de cliques: cliques da PAGINA divididos pelas visitas do MESMO periodo e fonte. O denominador e sempre mostrado.
    const rates: ClickRate[] = [];
    for (const c of rows.filter((r) => r.metricKey === "CLIQUES" && r.buttonId === null)) {
      const v = rows.find((r) => r.metricKey === "VISITAS" && r.pageId === c.pageId && r.periodStart === c.periodStart && r.periodEnd === c.periodEnd && r.source === c.source);
      if (v && v.value > 0) rates.push({ pageId: c.pageId, periodStart: c.periodStart, periodEnd: c.periodEnd, source: c.source, clicks: c.value, visits: v.value, percent: Math.round((c.value / v.value) * 1000) / 10 });
    }
    const published = metrics.map((m) => m.publishedAt).filter((d): d is Date => d !== null).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
    return {
      pages: pages.map((p) => ({ id: p.id, title: p.title, url: p.url, active: p.active, buttons: buttons.filter((b) => b.pageId === p.id).map((b) => ({ id: b.id, label: b.label, destinationUrl: b.destinationUrl, origin: b.origin, utmSource: b.utmSource, utmMedium: b.utmMedium, utmCampaign: b.utmCampaign, active: b.active })) })),
      rows,
      cards,
      rates,
      updatedAt: agency || !published ? null : published.toISOString(),
      pendingPublish: agency ? rows.filter((r) => !r.published).length : 0,
    };
  });
}
