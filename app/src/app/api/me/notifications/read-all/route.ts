import { getDb } from "@/server/db/client";
import { requireActor } from "@/server/http/actor";
import { limitMutation } from "@/server/http/api";
import { route } from "@/server/http/handler";
import { json } from "@/server/http/respond";
import { markAllNotificationsRead } from "@/server/services/notifications";

// Marca como lidos todos os avisos da PROPRIA pessoa.
export const POST = route<Record<string, never>>(async (req, { requestId }) => {
  const actor = await requireActor(req.headers);
  await limitMutation("notification", actor.userId);
  const updated = await markAllNotificationsRead(getDb(), actor.userId);
  return json({ updated }, 200, requestId);
});
