import { z } from "zod";
import { getDb } from "@/server/db/client";
import { requireActor } from "@/server/http/actor";
import { parseQuery } from "@/server/http/api";
import { route } from "@/server/http/handler";
import { json } from "@/server/http/respond";
import { loadMyNotifications } from "@/server/services/notifications";

// Avisos da PROPRIA pessoa (userId da sessao; nunca de id na URL ou no corpo). A RLS repete a regra no banco.
const query = z.object({ limit: z.coerce.number().int().min(1).max(50).default(20) });

export const GET = route<Record<string, never>>(async (req, { requestId }) => {
  const actor = await requireActor(req.headers);
  const { limit } = parseQuery(req, query);
  const { unread, items } = await loadMyNotifications(getDb(), actor.userId, limit);
  return json(
    {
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
    },
    200,
    requestId,
  );
});
