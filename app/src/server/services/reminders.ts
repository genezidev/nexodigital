import type { TenantContext } from "@/server/authorization/context";
import { systemContextForMaintenance } from "@/server/authorization/context";
import { assertCan } from "@/server/authorization/permissions";
import type { Db } from "@/server/db/client";
import { withSystem, withTenant } from "@/server/db/scope";
import { instantToZoned, zonedToInstant } from "@/server/domain/meeting-state";
import { nextRun, TARGET_HREF, type ReminderAudience, type ReminderRepeat, type ReminderTarget } from "@/server/domain/reminder-schedule";
import { ConflictError, DomainRuleError, NotFoundError } from "@/server/errors";
import { recordAudit } from "@/server/repositories/audit";

// Lembretes agendados pela agencia (spec 0006). ADMIN e STAFF atribuido criam e cancelam; o cliente so recebe o aviso. A tarefa
// agendada dispara os vencidos: o aviso vai para o sino e dali, pelos gatilhos do banco, para o e-mail e o push.

const MAX_ACTIVE_PER_CLIENT = 100;
const MAX_AHEAD_MS = 366 * 86_400_000;
const BATCH = 50;
const RESEND_MS = 60_000;

export interface ReminderInput {
  title: string;
  message?: string | null;
  date: string;
  time: string;
  target: ReminderTarget;
  audience: ReminderAudience;
  repeat: ReminderRepeat;
}

export async function createReminder(db: Db, ctx: TenantContext, input: ReminderInput, now: Date = new Date()) {
  assertCan(ctx, "reminder:write");
  const title = input.title.trim();
  const message = input.message?.trim() || null;
  if (!title || title.length > 120) throw new DomainRuleError("INVALID_TITLE", "O título precisa ter de 1 a 120 caracteres.");
  if (message && message.length > 200) throw new DomainRuleError("TOO_LONG", "A mensagem pode ter até 200 caracteres.");
  if (input.target === "FINANCEIRO" && input.audience !== "CLIENT_OWNERS") {
    throw new DomainRuleError("FINANCE_OWNERS_ONLY", "Lembrete que abre o Financeiro vai só para o responsável do cliente.");
  }
  return withTenant(db, ctx, async (s) => {
    const client = await s.tx.client.findUnique({ where: { id: ctx.clientId }, select: { timezone: true, status: true } });
    if (!client) throw new NotFoundError();
    if (client.status !== "ACTIVE") throw new ConflictError("CLIENT_NOT_ACTIVE", "O cliente não está ativo.");
    const at = zonedToInstant(input.date, input.time, client.timezone);
    if (!at) throw new DomainRuleError("INVALID_TIME", "Informe uma data e uma hora válidas.");
    if (at.getTime() <= now.getTime()) throw new DomainRuleError("PAST_TIME", "Escolha uma data e hora no futuro.");
    if (at.getTime() - now.getTime() > MAX_AHEAD_MS) throw new DomainRuleError("TOO_FAR", "Agende para no máximo um ano à frente.");
    const active = await s.tx.scheduledReminder.count({ where: { clientId: ctx.clientId, status: "AGENDADO" } });
    if (active >= MAX_ACTIVE_PER_CLIENT) throw new ConflictError("TOO_MANY", `Este cliente já tem ${MAX_ACTIVE_PER_CLIENT} lembretes agendados. Cancele algum antes.`);
    const row = await s.tx.scheduledReminder.create({
      data: {
        clientId: ctx.clientId,
        title,
        message,
        target: input.target,
        audience: input.audience,
        repeat: input.repeat,
        timezone: client.timezone,
        localTime: input.time,
        anchorDay: Number(instantToZoned(at, client.timezone).date.slice(8, 10)),
        nextRunAt: at,
        createdById: ctx.userId,
      },
      select: { id: true },
    });
    await recordAudit(s, { action: "reminder.created", entityType: "reminder", entityId: row.id });
    return { id: row.id };
  });
}

export async function cancelReminder(db: Db, ctx: TenantContext, id: string, now: Date = new Date()) {
  assertCan(ctx, "reminder:write");
  return withTenant(db, ctx, async (s) => {
    const found = await s.tx.scheduledReminder.findFirst({ where: { id, clientId: ctx.clientId }, select: { id: true } });
    if (!found) throw new NotFoundError();
    const changed = await s.tx.scheduledReminder.updateMany({ where: { id, clientId: ctx.clientId, status: "AGENDADO" }, data: { status: "CANCELADO", nextRunAt: null, updatedAt: now } });
    if (changed.count !== 1) throw new ConflictError("NOT_SCHEDULED", "Este lembrete já foi enviado ou cancelado.");
    await recordAudit(s, { action: "reminder.cancelled", entityType: "reminder", entityId: id });
    return { ok: true as const };
  });
}

/** Agendados primeiro (o mais proximo no topo); depois os encerrados mais recentes. */
export async function listReminders(db: Db, ctx: TenantContext) {
  assertCan(ctx, "reminder:read");
  return withTenant(db, ctx, async (s) => {
    const [scheduled, closed] = await Promise.all([
      s.tx.scheduledReminder.findMany({ where: { clientId: ctx.clientId, status: "AGENDADO" }, orderBy: { nextRunAt: "asc" }, take: MAX_ACTIVE_PER_CLIENT }),
      s.tx.scheduledReminder.findMany({ where: { clientId: ctx.clientId, status: { not: "AGENDADO" } }, orderBy: { updatedAt: "desc" }, take: 20 }),
    ]);
    return [...scheduled, ...closed];
  });
}

interface DueRow {
  id: string;
  client_id: string;
  client_name: string;
  client_status: string;
  title: string;
  message: string | null;
  target: ReminderTarget;
  audience: ReminderAudience;
  repeat: ReminderRepeat;
  timezone: string;
  local_time: string;
  anchor_day: number;
  next_run_at: Date;
}

/** `manualClientId`: envio pedido na hora (spec 0011), sem esperar o horario e so daquele cliente. */
async function fireOne(db: Db, id: string, now: Date, manualClientId: string | null = null): Promise<number | null> {
  return withSystem(db, systemContextForMaintenance(), async (tx) => {
    // Trava a linha: duas execucoes ao mesmo tempo nunca disparam o mesmo lembrete duas vezes.
    const [row] = await tx.$queryRaw<DueRow[]>`
      SELECT r.id::text AS id, r.client_id::text AS client_id, c.name AS client_name, c.status::text AS client_status, r.title, r.message, r.target, r.audience,
             r.repeat, r.timezone, r.local_time, r.anchor_day, r.next_run_at
        FROM scheduled_reminders r JOIN clients c ON c.id = r.client_id
       WHERE r.id = ${id}::uuid AND r.status = 'AGENDADO'
         AND (r.next_run_at <= ${now}::timestamptz OR r.client_id = ${manualClientId}::uuid)
         AND (${manualClientId}::uuid IS NULL OR (r.client_id = ${manualClientId}::uuid AND (r.last_sent_at IS NULL OR r.last_sent_at < ${new Date(now.getTime() - RESEND_MS)}::timestamptz)))
       FOR UPDATE OF r SKIP LOCKED`;
    if (!row) return null;
    let recipients = 0;
    if (row.client_status === "ACTIVE") {
      const dedup = manualClientId ? `rem:${row.id}:agora:${now.getTime()}` : `rem:${row.id}:${Math.floor(row.next_run_at.getTime() / 1000)}`;
      recipients = await tx.$executeRaw`
        INSERT INTO notifications (user_id, client_id, client_name, type, title, detail, href, entity_type, entity_id, dedup_key)
        SELECT p.user_id, ${row.client_id}::uuid, left(${row.client_name}, 120), 'REMINDER', ${row.title}, ${row.message}, ${TARGET_HREF[row.target]}, 'reminder', ${row.id}, ${dedup}
          FROM notification_recipients(${row.client_id}::uuid, ${row.audience}) p
        ON CONFLICT DO NOTHING`;
    }
    // Envio na hora de um lembrete que repete nao mexe na agenda (a nao ser que o horario ja tenha passado).
    const next =
      manualClientId && row.repeat !== "NENHUMA" && row.next_run_at > now
        ? row.next_run_at
        : nextRun(row.next_run_at, { timezone: row.timezone, localTime: row.local_time, repeat: row.repeat, anchorDay: row.anchor_day }, now);
    await tx.scheduledReminder.update({
      where: { id: row.id },
      data: {
        status: next ? "AGENDADO" : "CONCLUIDO",
        nextRunAt: next,
        lastSentAt: row.client_status === "ACTIVE" ? now : undefined,
        sentCount: row.client_status === "ACTIVE" ? { increment: 1 } : undefined,
        lastRecipients: recipients,
        updatedAt: now,
      },
    });
    return recipients;
  });
}

/** Envia um lembrete agendado agora. Quem repete continua agendado; o de uma vez so fica como enviado. */
export async function sendReminderNow(db: Db, ctx: TenantContext, id: string, now: Date = new Date()) {
  assertCan(ctx, "reminder:write");
  await withTenant(db, ctx, async (s) => {
    const found = await s.tx.scheduledReminder.findFirst({ where: { id, clientId: ctx.clientId }, select: { status: true, lastSentAt: true, client: { select: { status: true } } } });
    if (!found) throw new NotFoundError();
    if (found.status !== "AGENDADO") throw new ConflictError("NOT_SCHEDULED", "Este lembrete já foi enviado ou cancelado.");
    if (found.client.status !== "ACTIVE") throw new ConflictError("CLIENT_NOT_ACTIVE", "O cliente não está ativo.");
    if (found.lastSentAt && now.getTime() - found.lastSentAt.getTime() < RESEND_MS) throw new ConflictError("JUST_SENT", "Este lembrete acabou de ser enviado. Aguarde um minuto.");
  });
  const recipients = await fireOne(db, id, now, ctx.clientId);
  if (recipients === null) throw new ConflictError("JUST_SENT", "Este lembrete está sendo enviado. Atualize a página.");
  await withTenant(db, ctx, (s) => recordAudit(s, { action: "reminder.sent_now", entityType: "reminder", entityId: id }));
  return { ok: true as const, recipients };
}

export interface ReminderDelivery {
  person: string;
  readAt: Date | null;
  push: "PENDING" | "SENT" | "FAILED" | "SKIPPED" | null;
}

/** Quem recebeu o ultimo envio de cada lembrete: se abriu no sino e o que houve com o aviso no aparelho. */
export async function reminderDeliveries(db: Db, ctx: TenantContext, ids: string[]): Promise<Map<string, ReminderDelivery[]>> {
  assertCan(ctx, "reminder:read");
  const out = new Map<string, ReminderDelivery[]>();
  if (ids.length === 0) return out;
  const rows = await withTenant(db, ctx, (s) =>
    s.tx.$queryRaw<{ reminder_id: string; person: string; read_at: Date | null; push: ReminderDelivery["push"] }[]>`
      SELECT reminder_id::text AS reminder_id, person, read_at, push FROM nexo_reminder_deliveries(${ids}::uuid[])`,
  );
  for (const r of rows) out.set(r.reminder_id, [...(out.get(r.reminder_id) ?? []), { person: r.person, readAt: r.read_at, push: r.push }]);
  return out;
}

export interface ReminderRun {
  fired: number;
  notified: number;
  failed: number;
}

/** Dispara os lembretes vencidos. Idempotente; a falha de um nao impede os outros. */
export async function runDueReminders(db: Db, now: Date = new Date()): Promise<ReminderRun> {
  const ids = await withSystem(db, systemContextForMaintenance(), (tx) =>
    tx.$queryRaw<{ id: string }[]>`SELECT id::text AS id FROM scheduled_reminders WHERE status = 'AGENDADO' AND next_run_at <= ${now}::timestamptz ORDER BY next_run_at LIMIT ${BATCH}`,
  );
  const result: ReminderRun = { fired: 0, notified: 0, failed: 0 };
  for (const { id } of ids) {
    try {
      const recipients = await fireOne(db, id, now);
      if (recipients === null) continue;
      result.fired += 1;
      result.notified += recipients;
    } catch (error) {
      result.failed += 1;
      console.error("[lembretes] nao disparado:", error instanceof Error ? error.name : "erro");
    }
  }
  return result;
}
