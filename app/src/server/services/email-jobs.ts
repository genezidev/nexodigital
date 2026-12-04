import { getServerEnv } from "@/server/config/env";
import type { Db } from "@/server/db/client";
import { withSystem, type Tx } from "@/server/db/scope";
import { systemContextForMaintenance } from "@/server/authorization/context";
import { localDate } from "@/server/domain/local-date";
import { sendEmail, type OutgoingEmail } from "@/server/email/mailer";
import { digestEmail, notificationEmail } from "@/server/email/templates";
import { createFollowUps } from "@/server/services/follow-ups";
import { drainPush, type PushResult, type SendPushFn } from "@/server/services/push";
import { runDueReminders, type ReminderRun } from "@/server/services/reminders";

// Avisos por e-mail e tarefas diarias (spec 0005, P5). Quem entra na fila e decidido no banco (gatilho); aqui ficam
// o envio, o resumo e os lembretes. Tudo e idempotente: repetir a tarefa no mesmo dia nao duplica aviso nem e-mail.

export type SendFn = (message: OutgoingEmail) => Promise<void>;

const MAX_ATTEMPTS = 2;
const RETRY_MS = 10 * 60 * 1000;
const STALE_MS = 48 * 60 * 60 * 1000;
const BATCH = 20;
const DIGEST_ITEMS = 15;

/** Nome do erro, nunca a mensagem (pode conter dados). */
function errorName(error: unknown): string {
  return (error instanceof Error ? error.name : "erro").slice(0, 100);
}

function absoluteUrl(href: string): string {
  return new URL(href, getServerEnv().APP_URL).toString();
}

// ---------- Resumo diario: enfileira (um por pessoa por dia) ----------

/**
 * Enfileira o resumo do dia para quem tem aviso nao lido ainda nao enviado, nao desligou o resumo e nao esta bloqueado.
 * A chave tem a data do fuso configurado, entao repetir a tarefa no mesmo dia nao cria outro. Devolve quantos entraram.
 */
export async function enqueueDailyDigests(db: Db, now: Date): Promise<number> {
  const env = getServerEnv();
  const key = `digest:${localDate(now, env.DIGEST_TIMEZONE)}`;
  return withSystem(db, systemContextForMaintenance(), async (tx) => {
    const [row] = await tx.$queryRaw<{ n: number }[]>`SELECT enqueue_daily_digests(${key}, ${now}::timestamptz) AS n`;
    return row.n;
  });
}

// ---------- Lembretes de cobranca (agendados) ----------

/**
 * Avisos de cobranca: "vence hoje/amanha" (dono) e "vencida" (dono e agencia; repete a cada 7 dias de atraso).
 * O "hoje" e o do fuso de CADA cliente. Cliente nao ativo e cobranca sem saldo nao geram aviso. Tres comandos em lote
 * (nao um por cobranca); a chave unica por pessoa torna repetir a tarefa inofensivo. Devolve quantos avisos criou.
 */
export async function createInvoiceReminders(db: Db): Promise<number> {
  return withSystem(db, systemContextForMaintenance(), async (tx) => {
    await tx.$executeRaw`CREATE TEMP TABLE IF NOT EXISTS pending_invoices (id uuid, client_id uuid, client_name text, due_on date, days_late int, days_to_due int) ON COMMIT DROP`;
    await tx.$executeRaw`DELETE FROM pending_invoices`;
    await tx.$executeRaw`
      INSERT INTO pending_invoices
      SELECT i.id, i.client_id, c.name, i.due_on,
             GREATEST(((now() AT TIME ZONE c.timezone)::date - i.due_on), 0)::int,
             (i.due_on - (now() AT TIME ZONE c.timezone)::date)::int
        FROM invoices i JOIN clients c ON c.id = i.client_id
       WHERE i.status = 'ABERTA' AND c.status = 'ACTIVE'
         AND i.amount_cents > COALESCE((SELECT sum(CASE WHEN p.kind = 'PAGAMENTO' THEN p.amount_cents ELSE -p.amount_cents END) FROM payments p WHERE p.invoice_id = i.id), 0)
         AND (i.due_on - (now() AT TIME ZONE c.timezone)::date) <= 1`;
    const soon = await tx.$executeRaw`
      INSERT INTO notifications (user_id, client_id, client_name, type, title, detail, href, entity_type, entity_id, dedup_key)
      SELECT r.user_id, d.client_id, left(d.client_name, 120), 'INVOICE_DUE_SOON', 'Cobranca perto do vencimento',
             CASE WHEN d.days_to_due = 0 THEN 'Uma cobranca vence hoje.' ELSE 'Uma cobranca vence amanha.' END,
             '/portal/finance/' || d.id::text, 'invoice', d.id::text, 'due:' || d.id::text || ':' || d.due_on::text
        FROM pending_invoices d CROSS JOIN LATERAL notification_recipients(d.client_id, 'CLIENT_OWNERS') r
       WHERE d.days_to_due >= 0
      ON CONFLICT DO NOTHING`;
    const lateOwners = await tx.$executeRaw`
      INSERT INTO notifications (user_id, client_id, client_name, type, title, detail, href, entity_type, entity_id, dedup_key)
      SELECT r.user_id, d.client_id, left(d.client_name, 120), 'INVOICE_OVERDUE', 'Cobranca vencida',
             'Uma cobranca esta vencida e sem pagamento completo.',
             '/portal/finance/' || d.id::text, 'invoice', d.id::text, 'overdue:' || d.id::text || ':' || ((d.days_late - 1) / 7)::text
        FROM pending_invoices d CROSS JOIN LATERAL notification_recipients(d.client_id, 'CLIENT_OWNERS') r
       WHERE d.days_to_due < 0
      ON CONFLICT DO NOTHING`;
    const lateAgency = await tx.$executeRaw`
      INSERT INTO notifications (user_id, client_id, client_name, type, title, detail, href, entity_type, entity_id, dedup_key)
      SELECT r.user_id, d.client_id, left(d.client_name, 120), 'INVOICE_OVERDUE', 'Cobranca vencida de cliente',
             'Vencida ha ' || d.days_late::text || ' dia(s).',
             '/admin/finance/' || d.id::text || '?client=' || d.client_id::text, 'invoice', d.id::text, 'overdue:' || d.id::text || ':' || ((d.days_late - 1) / 7)::text
        FROM pending_invoices d CROSS JOIN LATERAL notification_recipients(d.client_id, 'AGENCY') r
       WHERE d.days_to_due < 0
      ON CONFLICT DO NOTHING`;
    return soon + lateOwners + lateAgency;
  });
}

// ---------- Envio da fila ----------

interface OutboxRow {
  id: string;
  user_id: string;
  kind: string;
  notification_id: string | null;
  attempts: number;
}

type SendOutcome = "sent" | "skipped" | "failed" | "retry";

async function buildMessage(tx: Tx, row: OutboxRow, email: string): Promise<OutgoingEmail | null> {
  if (row.kind === "IMMEDIATE" && row.notification_id) {
    const [n] = await tx.$queryRaw<{ title: string; client_name: string; href: string; read_at: Date | null }[]>`SELECT * FROM outbox_immediate_notification(${row.notification_id}::uuid)`;
    if (!n || n.read_at) return null; // ja viu no sino: nao precisa do e-mail
    return { to: email, ...notificationEmail({ title: n.title, clientName: n.client_name, url: absoluteUrl(n.href) }) };
  }
  // DIGEST: avisos nao lidos desde o ultimo resumo enviado (ou das ultimas 24 h), fora os que ja foram por e-mail imediato.
  const rows = await tx.$queryRaw<{ title: string; client_name: string }[]>`SELECT * FROM outbox_digest_items(${row.user_id}::uuid, 200)`;
  if (rows.length === 0) return null;
  const shown = rows.slice(0, DIGEST_ITEMS).map((r) => ({ title: r.title, clientName: r.client_name }));
  return { to: email, ...digestEmail({ items: shown, more: rows.length - shown.length, url: absoluteUrl("/") }) };
}

async function processOne(db: Db, id: string, now: Date, send: SendFn): Promise<SendOutcome | null> {
  return withSystem(db, systemContextForMaintenance(), async (tx) => {
    // Trava a linha: dois envios ao mesmo tempo nunca mandam o mesmo e-mail duas vezes.
    const [row] = await tx.$queryRaw<OutboxRow[]>`
      SELECT id::text AS id, user_id::text AS user_id, kind, notification_id::text AS notification_id, attempts
        FROM email_outbox WHERE id = ${id}::uuid AND status = 'PENDING' FOR UPDATE SKIP LOCKED`;
    if (!row) return null;
    const user = await tx.user.findUnique({ where: { id: row.user_id }, select: { email: true, banned: true, banExpires: true } });
    const banned = user ? user.banned && (!user.banExpires || user.banExpires > now) : true;
    const [pref] = await tx.$queryRaw<{ email_immediate: boolean; email_digest: boolean }[]>`SELECT email_immediate, email_digest FROM notification_preferences WHERE user_id = ${row.user_id}::uuid`;
    const wants = row.kind === "DIGEST" ? (pref?.email_digest ?? true) : (pref?.email_immediate ?? true);
    const message = !user || banned || !wants ? null : await buildMessage(tx, row, user.email);
    if (!message) {
      await tx.$executeRaw`UPDATE email_outbox SET status = 'SKIPPED' WHERE id = ${row.id}::uuid`;
      return "skipped";
    }
    try {
      await send(message);
    } catch (error) {
      const attempts = row.attempts + 1;
      const done = attempts >= MAX_ATTEMPTS;
      await tx.$executeRaw`UPDATE email_outbox SET attempts = ${attempts}, last_error = ${errorName(error)}, status = ${done ? "FAILED" : "PENDING"}, next_attempt_at = ${new Date(now.getTime() + RETRY_MS)}::timestamptz WHERE id = ${row.id}::uuid`;
      console.error("[email] aviso nao enviado:", errorName(error));
      return done ? "failed" : "retry";
    }
    await tx.$executeRaw`UPDATE email_outbox SET status = 'SENT', attempts = ${row.attempts + 1}, sent_at = ${now}::timestamptz, last_error = NULL WHERE id = ${row.id}::uuid`;
    return "sent";
  });
}

export interface DrainResult {
  sent: number;
  skipped: number;
  failed: number;
  retry: number;
  expired: number;
  limited: boolean;
}

/** Envia o que esta na fila, respeitando o teto diario. Imediatos primeiro. Falha de um e-mail nunca derruba os outros. */
export async function drainOutbox(db: Db, now: Date = new Date(), send: SendFn = sendEmail): Promise<DrainResult> {
  const env = getServerEnv();
  const result: DrainResult = { sent: 0, skipped: 0, failed: 0, retry: 0, expired: 0, limited: false };
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) return result; // sem provedor configurado: a fila espera
  const day = localDate(now, env.DIGEST_TIMEZONE);
  const { ids, sentToday } = await withSystem(db, systemContextForMaintenance(), async (tx) => {
    // E-mail que esperou mais de 48 h perdeu o sentido: sai da fila como expirado (FAILED).
    result.expired = await tx.$executeRaw`UPDATE email_outbox SET status = 'FAILED', last_error = 'expirado' WHERE status = 'PENDING' AND created_at < ${new Date(now.getTime() - STALE_MS)}::timestamptz`;
    const [{ n }] = await tx.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM email_outbox WHERE status = 'SENT' AND (sent_at AT TIME ZONE ${env.DIGEST_TIMEZONE})::date = ${day}::date`;
    const pending = await tx.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM email_outbox WHERE status = 'PENDING' AND next_attempt_at <= ${now}::timestamptz
       ORDER BY (kind = 'IMMEDIATE') DESC, created_at LIMIT ${BATCH}`;
    return { ids: pending.map((p) => p.id), sentToday: n };
  });
  let room = Math.max(env.EMAIL_DAILY_LIMIT - sentToday, 0);
  for (const id of ids) {
    if (room <= 0) {
      result.limited = true;
      break;
    }
    const outcome = await processOne(db, id, now, send);
    if (outcome === null) continue;
    result[outcome] += 1;
    if (outcome === "sent") room -= 1;
  }
  return result;
}

/** Tarefa das 08:00: lembretes (cobranca e pendencias paradas), resumo do dia e envio da fila. Cada etapa e isolada: uma falha nao impede as outras. */
export async function runDaily(db: Db, now: Date = new Date(), send: SendFn = sendEmail) {
  const out = { reminders: 0, followUps: 0, digests: 0, drain: null as DrainResult | null, scheduled: null as ReminderRun | null, push: null as PushResult | null, errors: [] as string[] };
  try {
    out.scheduled = await runDueReminders(db, now);
  } catch (error) {
    out.errors.push(`agendados:${errorName(error)}`);
  }
  try {
    out.reminders = await createInvoiceReminders(db);
  } catch (error) {
    out.errors.push(`lembretes:${errorName(error)}`);
  }
  try {
    out.followUps = await createFollowUps(db, now);
  } catch (error) {
    out.errors.push(`pendencias:${errorName(error)}`);
  }
  try {
    out.digests = await enqueueDailyDigests(db, now);
  } catch (error) {
    out.errors.push(`resumo:${errorName(error)}`);
  }
  try {
    // Os e-mails recem-enfileirados valem a partir de AGORA (a data do banco), nao do instante em que a tarefa comecou.
    out.drain = await drainOutbox(db, new Date(Math.max(now.getTime(), Date.now())), send);
  } catch (error) {
    out.errors.push(`envio:${errorName(error)}`);
  }
  try {
    out.push = await drainPush(db, new Date(Math.max(now.getTime(), Date.now())));
  } catch (error) {
    out.errors.push(`push:${errorName(error)}`);
  }
  try {
    // Copias de seguranca de exclusoes definitivas com mais de 14 dias saem de vez.
    await withSystem(db, systemContextForMaintenance(), (tx) => tx.$queryRaw`SELECT nexo_purge_expire(${now}::timestamptz) AS n`);
  } catch (error) {
    out.errors.push(`copias:${errorName(error)}`);
  }
  return out;
}

/**
 * Tarefa de 5 em 5 minutos: dispara os lembretes na hora marcada e esvazia as filas de e-mail e de push. Cada etapa e isolada.
 * Os campos do e-mail continuam na raiz da resposta (e o que os registros da VPS ja mostram).
 */
export async function runDrain(db: Db, now: Date = new Date(), send: SendFn = sendEmail, sendPush?: SendPushFn) {
  const errors: string[] = [];
  const step = async <T>(name: string, fn: () => Promise<T>): Promise<T | null> => {
    try {
      return await fn();
    } catch (error) {
      errors.push(`${name}:${errorName(error)}`);
      return null;
    }
  };
  const scheduled = await step("agendados", () => runDueReminders(db, now));
  const after = () => new Date(Math.max(now.getTime(), Date.now()));
  const email = await step("envio", () => drainOutbox(db, after(), send));
  const push = await step("push", () => drainPush(db, after(), sendPush));
  return { ...(email ?? { sent: 0, skipped: 0, failed: 0, retry: 0, expired: 0, limited: false }), scheduled, push, errors };
}
