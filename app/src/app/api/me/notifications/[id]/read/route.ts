import { getDb } from "@/server/db/client";
import { requireActor } from "@/server/http/actor";
import { limitMutation, uuid } from "@/server/http/api";
import { route } from "@/server/http/handler";
import { json } from "@/server/http/respond";
import { markNotificationRead } from "@/server/services/notifications";

// Marca UM aviso como lido. Aviso de outra pessoa (ou inexistente) nao muda nada e responde igual a "ja lido" (updated: 0).
export const POST = route<{ id: string }>(async (req, { params, requestId }) => {
  const actor = await requireActor(req.headers);
  await limitMutation("notification", actor.userId);
  const id = uuid(params.id);
  const updated = await markNotificationRead(getDb(), actor.userId, id);
  // 0 linhas: ja lido, ou nao e seu, ou nao existe. Quem chama so precisa saber que nada ficou pendente.
  return json({ updated }, 200, requestId);
});
