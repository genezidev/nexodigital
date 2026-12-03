import { pushSubscribeBody, pushUnsubscribeBody } from "@/lib/schemas-reminders";
import { getDb } from "@/server/db/client";
import { requireActor } from "@/server/http/actor";
import { limitMutation } from "@/server/http/api";
import { parseBody, route } from "@/server/http/handler";
import { json } from "@/server/http/respond";
import { subscribePush, unsubscribePush } from "@/server/services/push";

// Aparelho da PROPRIA pessoa (userId e sessao vem do cookie). Em modo suporte toda escrita ja e recusada por route().
export const POST = route(async (req, { requestId }) => {
  const actor = await requireActor(req.headers);
  await limitMutation("notification", actor.userId);
  const body = await parseBody(req, pushSubscribeBody);
  return json(await subscribePush(getDb(), actor.userId, actor.sessionToken, { endpoint: body.endpoint, ...body.keys }), 201, requestId);
});

export const DELETE = route(async (req, { requestId }) => {
  const actor = await requireActor(req.headers);
  await limitMutation("notification", actor.userId);
  const { endpoint } = await parseBody(req, pushUnsubscribeBody);
  return json(await unsubscribePush(getDb(), actor.userId, endpoint), 200, requestId);
});
