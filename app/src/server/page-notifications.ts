import "server-only";
import type { NotificationsPayload } from "@/lib/api/client";
import { getDb } from "@/server/db/client";
import { loadMyNotifications } from "@/server/services/notifications";

/** Avisos iniciais do sino para o layout. Falha aqui nunca derruba a pagina: sem avisos, o sino aparece vazio. */
export async function loadInitialNotifications(userId: string): Promise<NotificationsPayload | null> {
  try {
    const { unread, items } = await loadMyNotifications(getDb(), userId);
    return {
      unread,
      items: items.map((n) => ({
        id: n.id,
        clientName: n.clientName,
        type: n.type,
        title: n.title,
        detail: n.detail,
        href: n.href,
        readAt: n.readAt ? n.readAt.toISOString() : null,
        createdAt: n.createdAt.toISOString(),
      })),
    };
  } catch {
    return null;
  }
}
