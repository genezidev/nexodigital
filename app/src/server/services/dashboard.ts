import { cycleLabel } from "@/lib/cycle-period";
import type { TenantContext } from "@/server/authorization/context";
import { can } from "@/server/authorization/permissions";
import type { Db } from "@/server/db/client";
import { withTenant } from "@/server/db/scope";
import type { MetricCard } from "@/server/domain/metrics";
import { resolveAdminClientContext, type Actor } from "@/server/services/access";
import { listClientsForActor } from "@/server/services/clients";
import { loadInvoices, type InvoiceDto } from "@/server/services/finance";
import { loadImprovements, type ImprovementDto } from "@/server/services/improvements";
import { loadNextMeeting, type MeetingDto } from "@/server/services/meetings";
import { loadMetrics } from "@/server/services/metrics";
import { loadPortalPlan, pageContentsFor, pageScriptsFor } from "@/server/services/queries";

// Paineis (spec 0005, P6). Nada novo e guardado: cada bloco le o que ja existe pela mesma porta (e a mesma RLS) das telas dele, e
// SO aparece se a pessoa pode ler aquilo. Dado ausente e "sem dado", nunca zero. Progresso de entrega nao e crescimento comercial:
// o painel mostra entregas do plano e indicadores em blocos separados, cada um com a sua fonte.

const iso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Cada leitura abre a propria transacao com RLS. Disparar dezenas ao mesmo tempo esgota o pool de conexoes ("Unable to start a
 * transaction in the given time", visto no e2e com muitos clientes): por isso as leituras de um painel rodam uma depois da outra,
 * e so poucos clientes andam em paralelo no painel da agencia.
 */
async function sequence<T extends readonly (() => Promise<unknown>)[]>(fns: T): Promise<{ [K in keyof T]: Awaited<ReturnType<T[K]>> }> {
  const out: unknown[] = [];
  for (const f of fns) out.push(await f());
  return out as { [K in keyof T]: Awaited<ReturnType<T[K]>> };
}
async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}
const localToday = (tz: string, now: Date): string => {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return iso(now);
  }
};

// ---------------- Cliente ----------------

export interface ClientDashboard {
  today: string;
  /** Data (AAAA-MM-DD) da ultima publicacao de indicadores; null = nada publicado. */
  metricsUpdatedAt: string | null;
  plan: { planName: string; cycleLabel: string | null; progress: unknown | null } | null;
  metrics: MetricCard[] | null;
  metricAccounts: { id: string; network: string; handle: string }[];
  improvements: ImprovementDto[] | null;
  nextMeeting: MeetingDto | null;
  actions: {
    approvals: number;
    recordings: number;
    canApprove: boolean;
    openTasks: number;
    overdueTasks: number;
    invoice: Pick<InvoiceDto, "id" | "dueOn" | "balanceCents" | "status"> | null;
  };
}

export async function loadClientDashboard(db: Db, ctx: TenantContext, timezone: string, now: Date = new Date()): Promise<ClientDashboard> {
  const today = localToday(timezone, now);
  const [approvals, recordings, plan, metrics, improvements, nextMeeting, tasks, invoice] = await sequence([
    async () => (can(ctx, "content:read") ? (await pageContentsFor(db, ctx, { page: 1, pageSize: 1, sort: "plannedOn", dir: "asc", status: "AGUARDANDO_APROVACAO" })).total : 0),
    async () => (can(ctx, "script:read") ? (await pageScriptsFor(db, ctx, { page: 1, pageSize: 1, sort: "createdAt", dir: "desc", status: "AGUARDANDO_GRAVACAO" })).total : 0),
    async () => (can(ctx, "subscription:read") ? await loadPortalPlan(db, ctx, { now }) : null),
    async () => (can(ctx, "metric:read") ? await loadMetrics(db, ctx) : null),
    async () => (can(ctx, "improvement:read") ? await loadImprovements(db, ctx) : null),
    async () => (can(ctx, "meeting:read") ? await loadNextMeeting(db, ctx, now) : null),
    async () => (can(ctx, "meeting:read") ? await withTenant(db, ctx, (s) => s.tx.meetingTask.findMany({ where: { clientId: ctx.clientId, ownerSide: "CLIENTE", status: "ABERTA" }, select: { dueOn: true }, take: 500 })) : []),
    async () => (can(ctx, "finance:read") ? await loadInvoices(db, ctx, { page: 1, pageSize: 50, status: "ABERTA" }) : null),
  ] as const);
  // Cobranca: so a mais proxima ainda em aberto (vencida primeiro). O colaborador nunca chega aqui (sem finance:read).
  const open = invoice ? invoice.items.filter((i) => i.balanceCents > 0).sort((a, b) => a.dueOn.localeCompare(b.dueOn))[0] ?? null : null;
  return {
    today,
    metricsUpdatedAt: metrics?.updatedAt ? metrics.updatedAt.slice(0, 10) : null,
    plan: plan?.subscription ? { planName: plan.subscription.planName, cycleLabel: plan.cycle ? cycleLabel(plan.cycle) : null, progress: plan.progress } : null,
    metrics: metrics ? metrics.cards.slice(0, 4) : null,
    metricAccounts: metrics ? metrics.accounts.map((a) => ({ id: a.id, network: a.network, handle: a.handle })) : [],
    improvements: improvements ? improvements.slice(0, 3) : null,
    nextMeeting,
    actions: {
      approvals,
      recordings,
      canApprove: can(ctx, "content:approve"),
      openTasks: tasks.length,
      overdueTasks: tasks.filter((t) => t.dueOn !== null && iso(t.dueOn) < today).length,
      invoice: open ? { id: open.id, dueOn: open.dueOn, balanceCents: open.balanceCents, status: open.status } : null,
    },
  };
}

// ---------------- Agencia ----------------

export interface ClientPending {
  clientId: string;
  clientName: string;
  approvals: number;
  recordingsWaiting: number;
  recordingsToReview: number;
  reportsToPublish: number;
  /** null = a pessoa nao le o financeiro deste cliente (STAFF sem concessao): o painel nao mostra o campo. */
  overdueInvoices: number | null;
  meetingsThisWeek: number;
  overdueTasks: number;
  total: number;
}

export interface AgencyDashboard {
  clients: ClientPending[];
  clientsWithoutPending: number;
  truncated: boolean;
}

const LIMIT = 50;

/** Pendencias por cliente. Cada cliente e lido no contexto da propria pessoa (RLS e permissoes valem: STAFF so ve os atribuidos e so ve cobranca se tiver a concessao). */
export async function loadAgencyDashboard(db: Db, actor: Actor, now: Date = new Date()): Promise<AgencyDashboard> {
  const list = await listClientsForActor(db, actor, { page: 1, pageSize: LIMIT });
  const rows = await mapLimit(
    list.items,
    3,
    async (c): Promise<ClientPending> => {
      const ctx = await resolveAdminClientContext(db, actor, c.id);
      const tz = c.timezone ?? "America/Maceio";
      const today = localToday(tz, now);
      const weekEnd = new Date(now.getTime() + 7 * 24 * 3600 * 1000);
      const [approvals, scriptsWaiting, scriptsReceived, reports, meetings, tasks, invoices] = await sequence([
        async () => (can(ctx, "content:read") ? (await pageContentsFor(db, ctx, { page: 1, pageSize: 1, sort: "plannedOn", dir: "asc", status: "AGUARDANDO_APROVACAO" })).total : 0),
        async () => (can(ctx, "script:read") ? (await pageScriptsFor(db, ctx, { page: 1, pageSize: 1, sort: "createdAt", dir: "desc", status: "AGUARDANDO_GRAVACAO" })).total : 0),
        async () => (can(ctx, "script:read") ? (await pageScriptsFor(db, ctx, { page: 1, pageSize: 1, sort: "createdAt", dir: "desc", status: "GRAVACAO_RECEBIDA" })).total : 0),
        async () => (can(ctx, "report:read") ? await withTenant(db, ctx, (s) => s.tx.reportVersion.count({ where: { clientId: ctx.clientId, status: "RASCUNHO" } })) : 0),
        async () => (can(ctx, "meeting:read") ? await withTenant(db, ctx, (s) => s.tx.meeting.count({ where: { clientId: ctx.clientId, status: "AGENDADA", startsAt: { gte: now, lte: weekEnd } } })) : 0),
        async () => (can(ctx, "meeting:read") ? await withTenant(db, ctx, (s) => s.tx.meetingTask.count({ where: { clientId: ctx.clientId, status: "ABERTA", dueOn: { lt: new Date(`${today}T00:00:00Z`) } } })) : 0),
        async () => (can(ctx, "finance:read") ? await loadInvoices(db, ctx, { page: 1, pageSize: 50, status: "ABERTA" }) : null),
      ] as const);
      const overdue = invoices ? invoices.items.filter((i) => i.status === "VENCIDA").length : null;
      const total = approvals + scriptsWaiting + scriptsReceived + reports + meetings + tasks + (overdue ?? 0);
      return { clientId: c.id, clientName: c.name, approvals, recordingsWaiting: scriptsWaiting, recordingsToReview: scriptsReceived, reportsToPublish: reports, overdueInvoices: overdue, meetingsThisWeek: meetings, overdueTasks: tasks, total };
    },
  );
  const withPending = rows.filter((r) => r.total > 0).sort((a, b) => b.total - a.total || a.clientName.localeCompare(b.clientName, "pt-BR"));
  return { clients: withPending, clientsWithoutPending: rows.length - withPending.length, truncated: list.total > LIMIT };
}
