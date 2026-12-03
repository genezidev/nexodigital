import { sendNotification } from "web-push";
import { systemContextForMaintenance } from "@/server/authorization/context";
import { getServerEnv } from "@/server/config/env";
import type { Db } from "@/server/db/client";
import { withOwnRows, withSystem } from "@/server/db/scope";
import { isAllowedPushEndpoint } from "@/server/domain/push-endpoint";
import { DomainRuleError, ForbiddenError } from "@/server/errors";

// Push no aparelho (spec 0006). A inscricao e da pessoa e presa a sessao dela (banco); o envio roda na tarefa agendada, a partir
// da fila que o gatilho cria junto de cada aviso. Sem as chaves VAPID nada e enviado e a tela diz que ainda nao esta disponivel.

const MAX_ATTEMPTS = 3;
const RETRY_MS = 5 * 60 * 1000;
const STALE_MS = 24 * 60 * 60 * 1000;
const TTL_SECONDS = 24 * 60 * 60;
const SEND_TIMEOUT_MS = 5000;
const BATCH = 30;

export interface PushDevice {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export type SendPushFn = (device: PushDevice, payload: string) => Promise<void>;

/** Chave publica que o navegador usa para se inscrever; null = push indisponivel neste servidor. */
export function pushPublicKey(): string | null {
  const env = getServerEnv();
  return env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY ? env.VAPID_PUBLIC_KEY : null;
}

function configuredSender(): SendPushFn | null {
  const env = getServerEnv();
  const publicKey = env.VAPID_PUBLIC_KEY;
  const privateKey = env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return null;
  const subject = env.APP_URL.startsWith("https://") ? env.APP_URL : "mailto:no-reply@localhost.invalid";
  return async (device, payload) => {
    await sendNotification({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, payload, {
      vapidDetails: { subject, publicKey, privateKey },
      TTL: TTL_SECONDS,
      timeout: SEND_TIMEOUT_MS,
    });
  };
}

export async function subscribePush(db: Db, userId: string, sessionToken: string, device: PushDevice) {
  if (!pushPublicKey()) throw new DomainRuleError("PUSH_UNAVAILABLE", "As notificações no aparelho ainda não estão disponíveis.");
  if (!isAllowedPushEndpoint(device.endpoint)) throw new DomainRuleError("PUSH_ENDPOINT", "Este navegador usa um serviço de notificações que não é aceito.");
  if (!sessionToken) throw new ForbiddenError();
  await withOwnRows(db, userId, (tx) => tx.$queryRaw`SELECT push_subscribe(${device.endpoint}, ${device.p256dh}, ${device.auth}, ${sessionToken})::text`);
  return { ok: true as const };
}

export async function unsubscribePush(db: Db, userId: string, endpoint: string) {
  await withOwnRows(db, userId, (tx) => tx.pushSubscription.deleteMany({ where: { userId, endpoint } }));
  return { ok: true as const };
}

export interface PushResult {
  sent: number;
  skipped: number;
  failed: number;
  retry: number;
  removed: number;
}

/** Servico respondeu que a inscricao nao existe mais: o aparelho sai da lista. */
const isGone = (error: unknown): boolean => {
  const status = (error as { statusCode?: unknown } | null)?.statusCode;
  return status === 404 || status === 410;
};

interface Pending {
  id: string;
  user_id: string;
  notification_id: string;
  attempts: number;
}

async function processOne(db: Db, id: string, now: Date, send: SendPushFn, result: PushResult): Promise<void> {
  await withSystem(db, systemContextForMaintenance(), async (tx) => {
    const [row] = await tx.$queryRaw<Pending[]>`
      SELECT id::text AS id, user_id::text AS user_id, notification_id::text AS notification_id, attempts
        FROM push_outbox WHERE id = ${id}::uuid AND status = 'PENDING' FOR UPDATE SKIP LOCKED`;
    if (!row) return;
    const [item] = await tx.$queryRaw<{ title: string; client_name: string; detail: string | null; href: string; read_at: Date | null }[]>`SELECT * FROM push_item(${row.notification_id}::uuid)`;
    const user = await tx.user.findUnique({ where: { id: row.user_id }, select: { banned: true, banExpires: true } });
    const banned = user ? user.banned && (!user.banExpires || user.banExpires > now) : true;
    const devices = !item || item.read_at || banned ? [] : await tx.pushSubscription.findMany({ where: { userId: row.user_id }, select: { id: true, endpoint: true, p256dh: true, auth: true } });
    const usable = devices.filter((d) => isAllowedPushEndpoint(d.endpoint));
    if (!item || usable.length === 0) {
      await tx.$executeRaw`UPDATE push_outbox SET status = 'SKIPPED' WHERE id = ${row.id}::uuid`;
      result.skipped += 1;
      return;
    }
    const payload = JSON.stringify({ title: item.title, body: item.detail ?? item.client_name, href: item.href });
    const outcomes = await Promise.allSettled(usable.map((d) => send(d, payload)));
    const gone: string[] = [];
    let delivered = 0;
    outcomes.forEach((outcome, index) => {
      if (outcome.status === "fulfilled") delivered += 1;
      else if (isGone(outcome.reason)) gone.push(usable[index].id);
    });
    if (gone.length > 0) {
      await tx.pushSubscription.deleteMany({ where: { id: { in: gone } } });
      result.removed += gone.length;
    }
    if (delivered > 0) {
      await tx.$executeRaw`UPDATE push_outbox SET status = 'SENT', attempts = ${row.attempts + 1}, sent_at = ${now}::timestamptz WHERE id = ${row.id}::uuid`;
      result.sent += 1;
    } else if (gone.length === usable.length) {
      await tx.$executeRaw`UPDATE push_outbox SET status = 'SKIPPED' WHERE id = ${row.id}::uuid`;
      result.skipped += 1;
    } else {
      const attempts = row.attempts + 1;
      const done = attempts >= MAX_ATTEMPTS;
      await tx.$executeRaw`UPDATE push_outbox SET attempts = ${attempts}, status = ${done ? "FAILED" : "PENDING"}, next_attempt_at = ${new Date(now.getTime() + RETRY_MS)}::timestamptz WHERE id = ${row.id}::uuid`;
      result[done ? "failed" : "retry"] += 1;
    }
  });
}

/** Envia a fila de push. Aviso ja lido no sino nao vai ao aparelho; o que esperou mais de 24 h expira. */
export async function drainPush(db: Db, now: Date = new Date(), send: SendPushFn | null = configuredSender()): Promise<PushResult> {
  const result: PushResult = { sent: 0, skipped: 0, failed: 0, retry: 0, removed: 0 };
  if (!send) return result;
  const ids = await withSystem(db, systemContextForMaintenance(), async (tx) => {
    result.failed += await tx.$executeRaw`UPDATE push_outbox SET status = 'FAILED' WHERE status = 'PENDING' AND created_at < ${new Date(now.getTime() - STALE_MS)}::timestamptz`;
    return tx.$queryRaw<{ id: string }[]>`SELECT id::text AS id FROM push_outbox WHERE status = 'PENDING' AND next_attempt_at <= ${now}::timestamptz ORDER BY created_at LIMIT ${BATCH}`;
  });
  for (const { id } of ids) {
    try {
      await processOne(db, id, now, send, result);
    } catch (error) {
      console.error("[push] aviso nao enviado:", error instanceof Error ? error.name : "erro");
    }
  }
  return result;
}
