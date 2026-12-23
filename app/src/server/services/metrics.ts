import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import type { TenantContext } from "@/server/authorization/context";
import { assertCan } from "@/server/authorization/permissions";
import type { Db } from "@/server/db/client";
import { withTenant, type Scoped } from "@/server/db/scope";
import { localDate } from "@/server/domain/local-date";
import { parseCsv, validateRows, type ColumnMapping, type ParsedRow, type RowIssue } from "@/server/domain/metric-csv";
import { buildCards, metricDef, ORIGIN_LABEL, type MetricCard, type MetricOrigin, type MetricPoint } from "@/server/domain/metrics";
import { ConflictError, DomainRuleError, NotFoundError } from "@/server/errors";
import { recordAudit } from "@/server/repositories/audit";
import { requireHttpsLink } from "@/server/services/contracts";

// Indicadores (spec 0005, P1, D-0030). A agencia registra e importa (rascunho); so o ADMIN confirma importacao e publica;
// o cliente so ve o PUBLICADO (RLS). Valor nunca e sobrescrito: mudou = nova revisao. Dado ausente nao tem linha.

export const NETWORKS = ["INSTAGRAM", "FACEBOOK", "TIKTOK", "YOUTUBE", "LINKEDIN", "SITE", "OUTRA"] as const;
export type Network = (typeof NETWORKS)[number];
export const NETWORK_LABEL: Record<Network, string> = { INSTAGRAM: "Instagram", FACEBOOK: "Facebook", TIKTOK: "TikTok", YOUTUBE: "YouTube", LINKEDIN: "LinkedIn", SITE: "Site", OUTRA: "Outra" };

const iso = (d: Date) => d.toISOString().slice(0, 10);
/** Data civil real. "2026-02-31" nao existe (o JS a empurraria para marco): e recusada em vez de gravar outro dia. */
export const day = (s: string) => {
  const d = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || iso(d) !== s) throw new DomainRuleError("INVALID_DATE", "Essa data não existe no calendário.");
  return d;
};
const num = (v: Prisma.Decimal | { toString(): string }) => Number(v.toString());

export async function today(s: Scoped): Promise<string> {
  const c = await s.tx.client.findUnique({ where: { id: s.ctx.clientId }, select: { timezone: true } });
  return localDate(new Date(), c?.timezone ?? "America/Maceio");
}

// ---------- Contas ----------

export async function listAccounts(db: Db, ctx: TenantContext) {
  assertCan(ctx, "metric:read");
  return withTenant(db, ctx, (s) => s.tx.socialAccount.findMany({ where: { clientId: ctx.clientId }, orderBy: [{ active: "desc" }, { network: "asc" }, { handle: "asc" }], select: { id: true, network: true, handle: true, active: true } }));
}

export async function createAccount(db: Db, ctx: TenantContext, input: { network: Network; handle: string }) {
  assertCan(ctx, "metric:write");
  const handle = input.handle.trim();
  if (!handle || handle.length > 80) throw new DomainRuleError("INVALID_HANDLE", "Informe o nome do canal (até 80 caracteres).");
  return withTenant(db, ctx, async (s) => {
    const dup = await s.tx.socialAccount.findFirst({ where: { clientId: ctx.clientId, network: input.network, handle }, select: { id: true } });
    if (dup) throw new ConflictError("ACCOUNT_EXISTS", "Esse canal já está cadastrado.");
    const a = await s.tx.socialAccount.create({ data: { clientId: ctx.clientId, network: input.network, handle, createdById: ctx.userId } });
    await recordAudit(s, { action: "metric_account.created", entityType: "social_account", entityId: a.id, diff: { network: a.network } });
    return { id: a.id };
  });
}

export async function setAccountActive(db: Db, ctx: TenantContext, accountId: string, active: boolean) {
  assertCan(ctx, "metric:write");
  return withTenant(db, ctx, async (s) => {
    const r = await s.tx.socialAccount.updateMany({ where: { id: accountId, clientId: ctx.clientId }, data: { active } });
    if (r.count === 0) throw new NotFoundError();
    await recordAudit(s, { action: active ? "metric_account.activated" : "metric_account.deactivated", entityType: "social_account", entityId: accountId });
    return { ok: true as const };
  });
}

async function requireAccount(s: Scoped, accountId: string) {
  const a = await s.tx.socialAccount.findFirst({ where: { id: accountId, clientId: s.ctx.clientId }, select: { id: true, active: true } });
  if (!a) throw new NotFoundError();
  if (!a.active) throw new DomainRuleError("ACCOUNT_INACTIVE", "Esse canal está desativado.");
  return a;
}

// ---------- Gravar um valor (nova linha ou nova revisao) ----------

type Outcome = "CRIADO" | "REVISADO" | "IGUAL";

interface Row {
  accountId: string;
  metricKey: string;
  origin: MetricOrigin;
  periodStart: string;
  periodEnd: string;
  collectedOn: string;
  value: number;
  source: string;
  method: "MANUAL" | "IMPORTACAO";
  evidenceUrl: string | null;
  note: string | null;
  importId?: string | null;
}

/** Mesma chave e mesmo valor: nada muda. Valor diferente: a atual deixa de ser atual e entra a revisao seguinte. */
async function writeValue(s: Scoped, r: Row): Promise<Outcome> {
  const def = metricDef(r.metricKey);
  if (!def) throw new DomainRuleError("UNKNOWN_METRIC", "Métrica desconhecida.");
  const current = await s.tx.metricSnapshot.findFirst({
    where: { clientId: s.ctx.clientId, accountId: r.accountId, metricKey: r.metricKey, periodStart: day(r.periodStart), periodEnd: day(r.periodEnd), source: r.source, origin: r.origin, isCurrent: true },
  });
  if (current && num(current.value) === r.value) return "IGUAL";
  if (current) await s.tx.metricSnapshot.update({ where: { id: current.id }, data: { isCurrent: false } });
  await s.tx.metricSnapshot.create({
    data: {
      clientId: s.ctx.clientId,
      accountId: r.accountId,
      metricKey: r.metricKey,
      unit: def.unit,
      origin: r.origin,
      periodStart: day(r.periodStart),
      periodEnd: day(r.periodEnd),
      collectedOn: day(r.collectedOn),
      value: r.value,
      source: r.source,
      method: r.method,
      evidenceUrl: r.evidenceUrl,
      note: r.note,
      revision: current ? current.revision + 1 : 1,
      supersedesId: current?.id ?? null,
      importId: r.importId ?? null,
      createdById: s.ctx.userId,
    },
  });
  return current ? "REVISADO" : "CRIADO";
}

function checkPeriod(metricKey: string, start: string, end: string, todayIso: string) {
  const def = metricDef(metricKey);
  if (!def) throw new DomainRuleError("UNKNOWN_METRIC", "Métrica desconhecida.");
  if (end < start) throw new DomainRuleError("INVALID_PERIOD", "O fim do período não pode ser antes do início.");
  if (end > todayIso) throw new DomainRuleError("FUTURE_PERIOD", "O período não pode terminar no futuro.");
  if (def.kind === "SNAPSHOT" && start !== end) throw new DomainRuleError("SNAPSHOT_ONE_DAY", `${def.label} é uma foto de um dia: início e fim precisam ser iguais.`);
}

export interface RecordMetricInput {
  accountId: string;
  metricKey: string;
  origin: MetricOrigin;
  periodStart: string;
  periodEnd: string;
  value: number;
  source: string;
  evidenceUrl?: string | null;
  note?: string | null;
  publish?: boolean;
}

export async function recordMetric(db: Db, ctx: TenantContext, input: RecordMetricInput) {
  assertCan(ctx, "metric:write");
  if (input.publish) assertCan(ctx, "metric:publish");
  const def = metricDef(input.metricKey);
  if (!def) throw new DomainRuleError("UNKNOWN_METRIC", "Métrica desconhecida.");
  if (!Number.isFinite(input.value) || input.value < 0) throw new DomainRuleError("INVALID_VALUE", "O valor precisa ser um número maior ou igual a zero.");
  if (def.unit === "CONTAGEM" && !Number.isInteger(input.value)) throw new DomainRuleError("INVALID_VALUE", `${def.label} precisa ser um número inteiro.`);
  const source = input.source.trim();
  if (!source || source.length > 80) throw new DomainRuleError("SOURCE_REQUIRED", "Informe a fonte do número (até 80 caracteres).");
  const evidenceUrl = requireHttpsLink(input.evidenceUrl, "O link da evidência");
  return withTenant(db, ctx, async (s) => {
    await requireAccount(s, input.accountId);
    const t = await today(s);
    checkPeriod(input.metricKey, input.periodStart, input.periodEnd, t);
    const { publish, ...fields } = input;
    const outcome = await writeValue(s, { ...fields, source, collectedOn: t, method: "MANUAL", evidenceUrl, note: input.note?.trim() || null });
    if (outcome !== "IGUAL") await recordAudit(s, { action: outcome === "REVISADO" ? "metric.revised" : "metric.recorded", entityType: "metric", entityId: input.accountId, diff: { metric: input.metricKey, period: `${input.periodStart}..${input.periodEnd}` } });
    if (publish) {
      const r = await s.tx.metricSnapshot.updateMany({
        where: { clientId: ctx.clientId, accountId: input.accountId, metricKey: input.metricKey, periodStart: day(input.periodStart), periodEnd: day(input.periodEnd), source, origin: input.origin, isCurrent: true, publishedAt: null },
        data: { publishedAt: new Date(), publishedById: ctx.userId },
      });
      if (r.count > 0) await recordAudit(s, { action: "metric.published", entityType: "metric", entityId: ctx.clientId, diff: { metric: input.metricKey, period: `${input.periodStart}..${input.periodEnd}`, count: r.count } });
    }
    return { outcome };
  });
}

// ---------- Importacao CSV ----------

export interface ImportInput {
  accountId: string;
  source: string;
  fileName: string;
  csv: string;
  mapping: ColumnMapping;
  origin: MetricOrigin;
}

export interface ImportPreview {
  headers: string[];
  fileHash: string;
  alreadyImported: boolean;
  read: number;
  errors: RowIssue[];
  absent: number;
  duplicates: number;
  counts: { novo: number; revisao: number; igual: number };
  sample: { line: number; metricKey: string; periodStart: string; periodEnd: string; value: number; status: Outcome; previous: number | null }[];
}

const hashOf = (csv: string) => createHash("sha256").update(csv).digest("hex");

async function classify(s: Scoped, input: ImportInput, rows: ParsedRow[]) {
  const out: { row: ParsedRow; status: Outcome; previous: number | null }[] = [];
  for (const row of rows) {
    const cur = await s.tx.metricSnapshot.findFirst({
      where: { clientId: s.ctx.clientId, accountId: input.accountId, metricKey: row.metricKey, periodStart: day(row.periodStart), periodEnd: day(row.periodEnd), source: input.source.trim(), origin: input.origin, isCurrent: true },
      select: { value: true },
    });
    const previous = cur ? num(cur.value) : null;
    out.push({ row, previous, status: previous === null ? "CRIADO" : previous === row.value ? "IGUAL" : "REVISADO" });
  }
  return out;
}

function readCsv(input: ImportInput, todayIso: string) {
  const parsed = parseCsv(input.csv);
  if (!parsed.ok) throw new DomainRuleError("INVALID_CSV", parsed.error);
  const v = validateRows(parsed.headers, parsed.rows, input.mapping, todayIso);
  if (!v.ok) throw new DomainRuleError("INVALID_MAPPING", v.error);
  return { headers: parsed.headers, read: parsed.rows.length, result: v.result };
}

/** Previa: le, valida e compara com o que ja existe. Nao grava nada. Quem escreve (ADMIN e STAFF) pode ver a previa. */
export async function previewImport(db: Db, ctx: TenantContext, input: ImportInput): Promise<ImportPreview> {
  assertCan(ctx, "metric:write");
  if (!input.source.trim() || input.source.trim().length > 80) throw new DomainRuleError("SOURCE_REQUIRED", "Informe a fonte do arquivo (até 80 caracteres).");
  return withTenant(db, ctx, async (s) => {
    await requireAccount(s, input.accountId);
    const { headers, read, result } = readCsv(input, await today(s));
    const classified = await classify(s, input, result.rows);
    const fileHash = hashOf(input.csv);
    const dup = await s.tx.metricImport.findFirst({ where: { clientId: ctx.clientId, accountId: input.accountId, fileHash }, select: { id: true } });
    return {
      headers,
      fileHash,
      alreadyImported: Boolean(dup),
      read,
      errors: result.errors.slice(0, 100),
      absent: result.absent,
      duplicates: result.duplicates,
      counts: { novo: classified.filter((c) => c.status === "CRIADO").length, revisao: classified.filter((c) => c.status === "REVISADO").length, igual: classified.filter((c) => c.status === "IGUAL").length },
      sample: classified.slice(0, 50).map((c) => ({ line: c.row.line, metricKey: c.row.metricKey, periodStart: c.row.periodStart, periodEnd: c.row.periodEnd, value: c.row.value, status: c.status, previous: c.previous })),
    };
  });
}

/**
 * Confirma: tudo ou nada, numa transacao. Qualquer linha com erro recusa o arquivo inteiro (corrija e envie de novo).
 * O mesmo arquivo na mesma conta nao entra duas vezes (hash); valor igual nao cria linha; valor diferente cria revisao.
 */
export async function confirmImport(db: Db, ctx: TenantContext, input: ImportInput) {
  assertCan(ctx, "metric:import");
  const source = input.source.trim();
  if (!source || source.length > 80) throw new DomainRuleError("SOURCE_REQUIRED", "Informe a fonte do arquivo (até 80 caracteres).");
  const fileName = input.fileName.trim().slice(0, 200) || "arquivo.csv";
  return withTenant(db, ctx, async (s) => {
    await requireAccount(s, input.accountId);
    const { read, result } = readCsv({ ...input, source }, await today(s));
    if (result.errors.length > 0) throw new DomainRuleError("IMPORT_HAS_ERRORS", `O arquivo tem ${result.errors.length} linha(s) com erro. Nada foi gravado: corrija e envie de novo.`);
    if (result.rows.length === 0) throw new DomainRuleError("IMPORT_EMPTY", "Nenhuma linha com valor para importar.");
    const fileHash = hashOf(input.csv);
    const dup = await s.tx.metricImport.findFirst({ where: { clientId: ctx.clientId, accountId: input.accountId, fileHash }, select: { id: true } });
    if (dup) throw new ConflictError("ALREADY_IMPORTED", "Este arquivo já foi importado para este canal.");
    const t = await today(s);
    // Conta antes de gravar: a importacao nasce com os numeros finais (a tabela nao aceita UPDATE).
    const plan = await classify(s, { ...input, source }, result.rows);
    const created = plan.filter((p) => p.status === "CRIADO").length;
    const revised = plan.filter((p) => p.status === "REVISADO").length;
    const unchanged = plan.filter((p) => p.status === "IGUAL").length;
    const imp = await s.tx.metricImport.create({
      data: { clientId: ctx.clientId, accountId: input.accountId, source, fileName, fileHash, rowsRead: read, rowsCreated: created, rowsRevised: revised, rowsUnchanged: unchanged, rowsAbsent: result.absent, rowsRejected: result.duplicates, createdById: ctx.userId },
    });
    for (const { row } of plan) {
      await writeValue(s, { accountId: input.accountId, metricKey: row.metricKey, origin: input.origin, periodStart: row.periodStart, periodEnd: row.periodEnd, collectedOn: t, value: row.value, source, method: "IMPORTACAO", evidenceUrl: null, note: null, importId: imp.id });
    }
    await recordAudit(s, { action: "metric.imported", entityType: "metric_import", entityId: imp.id, diff: { created, revised, unchanged, absent: result.absent } });
    return { importId: imp.id, created, revised, unchanged, absent: result.absent, duplicates: result.duplicates, fileName };
  });
}

// ---------- Publicar ----------

/** So o ADMIN. Publica os indicadores ATUAIS ainda nao publicados cujo periodo termina dentro de [de, ate]. */
export async function publishMetrics(db: Db, ctx: TenantContext, input: { from: string; to: string }) {
  assertCan(ctx, "metric:publish");
  if (input.to < input.from) throw new DomainRuleError("INVALID_PERIOD", "O fim não pode ser antes do início.");
  return withTenant(db, ctx, async (s) => {
    const r = await s.tx.metricSnapshot.updateMany({
      where: { clientId: ctx.clientId, isCurrent: true, publishedAt: null, periodEnd: { gte: day(input.from), lte: day(input.to) } },
      data: { publishedAt: new Date(), publishedById: ctx.userId },
    });
    if (r.count === 0) throw new DomainRuleError("NOTHING_TO_PUBLISH", "Não há indicadores novos para publicar nesse período.");
    await recordAudit(s, { action: "metric.published", entityType: "metric", entityId: ctx.clientId, diff: { from: input.from, to: input.to, count: r.count } });
    return { published: r.count };
  });
}

// ---------- Leitura ----------

export interface MetricRowOut {
  id: string;
  accountId: string;
  metricKey: string;
  origin: MetricOrigin;
  periodStart: string;
  periodEnd: string;
  value: number;
  source: string;
  method: string;
  evidenceUrl: string | null;
  note: string | null;
  revision: number;
  collectedOn: string;
  published: boolean;
  /** Revisoes anteriores do mesmo numero, da mais nova para a mais antiga. So a agencia recebe. */
  history?: { revision: number; value: number; collectedOn: string; published: boolean }[];
}

const toRow = (r: { id: string; accountId: string; metricKey: string; origin: string; periodStart: Date; periodEnd: Date; value: Prisma.Decimal; source: string; method: string; evidenceUrl: string | null; note: string | null; revision: number; collectedOn: Date; publishedAt: Date | null }): MetricRowOut => ({
  id: r.id,
  accountId: r.accountId,
  metricKey: r.metricKey,
  origin: r.origin as MetricOrigin,
  periodStart: iso(r.periodStart),
  periodEnd: iso(r.periodEnd),
  value: num(r.value),
  source: r.source,
  method: r.method,
  evidenceUrl: r.evidenceUrl,
  note: r.note,
  revision: r.revision,
  collectedOn: iso(r.collectedOn),
  published: r.publishedAt !== null,
});

/** Chave de um numero: tudo o que identifica "o mesmo dado" entre revisoes. */
const rowKey = (r: MetricRowOut) => `${r.accountId}|${r.metricKey}|${r.source}|${r.origin}|${r.periodStart}|${r.periodEnd}`;

const toPoint = (r: MetricRowOut): MetricPoint => ({ accountId: r.accountId, metricKey: r.metricKey, source: r.source, origin: r.origin, periodStart: r.periodStart, periodEnd: r.periodEnd, value: r.value });

/** Agencia: tudo que e atual (rascunho e publicado). Cliente: so o publicado, na ultima revisao publicada de cada periodo. */
export async function loadMetrics(db: Db, ctx: TenantContext, opts: { from?: string; to?: string } = {}) {
  assertCan(ctx, "metric:read");
  const agency = ctx.globalRole === "ADMIN" || ctx.memberRole === "STAFF";
  return withTenant(db, ctx, async (s) => {
    const rows = await s.tx.metricSnapshot.findMany({
      where: {
        clientId: ctx.clientId,
        ...(agency ? { isCurrent: true } : {}),
      },
      orderBy: [{ periodEnd: "desc" }, { revision: "desc" }],
      take: 2000,
    });
    let out = rows.map(toRow);
    if (!agency) {
      // O cliente (RLS) so recebe linhas publicadas; fica a de maior revisao de cada periodo.
      const seen = new Set<string>();
      out = out.filter((r) => {
        const k = rowKey(r);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    }
    if (agency && out.some((r) => r.revision > 1)) {
      const old = await s.tx.metricSnapshot.findMany({ where: { clientId: ctx.clientId, isCurrent: false }, orderBy: { revision: "desc" }, take: 2000 });
      const byKey = new Map<string, NonNullable<MetricRowOut["history"]>>();
      for (const r of old.map(toRow)) byKey.set(rowKey(r), [...(byKey.get(rowKey(r)) ?? []), { revision: r.revision, value: r.value, collectedOn: r.collectedOn, published: r.published }]);
      out = out.map((r) => ({ ...r, history: byKey.get(rowKey(r)) }));
    }
    const accounts = await s.tx.socialAccount.findMany({ where: { clientId: ctx.clientId }, select: { id: true, network: true, handle: true, active: true } });
    // O periodo filtra o que aparece; a comparacao do cartao ainda enxerga o periodo anterior a ele.
    const pendingPublish = agency ? out.filter((r) => !r.published).length : 0;
    const cards: MetricCard[] = buildCards(out.filter((r) => !opts.to || r.periodStart <= opts.to).map(toPoint)).filter((c) => !opts.from || c.current.periodEnd >= opts.from);
    const any = out.length > 0;
    out = out.filter((r) => (!opts.from || r.periodEnd >= opts.from) && (!opts.to || r.periodStart <= opts.to));
    const lastPublished = agency ? null : (rows.map((r) => r.publishedAt).filter((d): d is Date => d !== null).sort((a, b) => b.getTime() - a.getTime())[0] ?? null);
    return { rows: out, cards, accounts, updatedAt: lastPublished ? lastPublished.toISOString() : null, pendingPublish, any };
  });
}

// ---------- Exportar CSV ----------

const CSV_HEADER = ["canal", "metrica", "origem", "inicio", "fim", "valor", "fonte", "metodo", "coletado_em", "revisao", "publicado", "evidencia", "observacao"];

/** Celula segura: aspas duplicadas e, se comecar com = + - @ (planilha executaria como formula), um apostrofo na frente. */
export function csvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",;\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export async function exportMetricsCsv(db: Db, ctx: TenantContext, opts: { from?: string; to?: string } = {}): Promise<string> {
  const data = await loadMetrics(db, ctx, opts);
  const acc = new Map(data.accounts.map((a) => [a.id, `${NETWORK_LABEL[a.network as Network] ?? a.network} ${a.handle}`]));
  const lines = [CSV_HEADER.join(",")];
  for (const r of data.rows) {
    lines.push(
      [acc.get(r.accountId) ?? "", metricDef(r.metricKey)?.label ?? r.metricKey, ORIGIN_LABEL[r.origin], r.periodStart, r.periodEnd, String(r.value), r.source, r.method, r.collectedOn, String(r.revision), r.published ? "sim" : "nao", r.evidenceUrl ?? "", r.note ?? ""].map(csvCell).join(","),
    );
  }
  return lines.join("\r\n") + "\r\n";
}
