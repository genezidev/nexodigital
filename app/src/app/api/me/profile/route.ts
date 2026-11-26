import { getDb } from "@/server/db/client";
import { requireActor } from "@/server/http/actor";
import { limitMutation } from "@/server/http/api";
import { parseBody, route } from "@/server/http/handler";
import { json } from "@/server/http/respond";
import { setOwnName } from "@/server/services/preferences";
import { profileNameSchema } from "@/lib/schemas";

// Nome da PROPRIA pessoa (userId da sessao). Nao aceita id, e-mail nem papel no corpo: o schema recusa campos extras.
export const PATCH = route(async (req, { requestId }) => {
  const actor = await requireActor(req.headers);
  await limitMutation("team", actor.userId);
  const { name } = await parseBody(req, profileNameSchema.strict());
  const result = await setOwnName(getDb(), actor.userId, name);
  return json({ name: result.name }, 200, requestId);
});
