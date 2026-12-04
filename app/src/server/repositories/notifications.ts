import type { Tx } from "@/server/db/scope";

export type NotificationAudience = "AGENCY" | "CLIENT_APPROVERS" | "CLIENT_ALL" | "CLIENT_OWNERS";

export interface NewNotificationRow {
  userId: string;
  /** Vazio so no aviso de seguranca (o banco recusa nos outros tipos). */
  clientId: string | null;
  clientName: string;
  type: string;
  title: string;
  detail: string | null;
  href: string;
  entityType: string | null;
  entityId: string | null;
}

/** Ids de quem deve ser avisado (funcao do banco: so ids, so do cliente da sessao ou do sistema). */
export async function recipientIds(tx: Tx, clientId: string, audience: NotificationAudience): Promise<string[]> {
  const rows = await tx.$queryRaw<{ user_id: string }[]>`SELECT user_id FROM notification_recipients(${clientId}::uuid, ${audience})`;
  return rows.map((r) => r.user_id);
}

export async function insertNotifications(tx: Tx, rows: NewNotificationRow[]) {
  if (rows.length === 0) return;
  await tx.notification.createMany({ data: rows });
}

const SELECT = { id: true, clientName: true, type: true, title: true, detail: true, href: true, readAt: true, createdAt: true } as const;

export function listOwnNotifications(tx: Tx, userId: string, limit: number) {
  return tx.notification.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: limit, select: SELECT });
}

export function countOwnUnread(tx: Tx, userId: string) {
  return tx.notification.count({ where: { userId, readAt: null } });
}

export async function markOwnRead(tx: Tx, userId: string, id: string, at: Date): Promise<number> {
  const r = await tx.notification.updateMany({ where: { id, userId, readAt: null }, data: { readAt: at } });
  return r.count;
}

export async function markAllOwnRead(tx: Tx, userId: string, at: Date): Promise<number> {
  const r = await tx.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: at } });
  return r.count;
}
