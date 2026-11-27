import { z } from "zod";
import { getDb } from "@/server/db/client";
import { requireActor } from "@/server/http/actor";
import { limitMutation } from "@/server/http/api";
import { parseBody, route } from "@/server/http/handler";
import { json } from "@/server/http/respond";
import { setEmailPreferences } from "@/server/services/preferences";

// Preferencias de e-mail da PROPRIA pessoa (userId da sessao; nunca de id no corpo). A RLS repete a regra no banco.
const body = z.strictObject({ emailImmediate: z.boolean(), emailDigest: z.boolean() });

export const PUT = route<Record<string, never>>(async (req, { requestId }) => {
  const actor = await requireActor(req.headers);
  await limitMutation("notification", actor.userId);
  const input = await parseBody(req, body);
  return json(await setEmailPreferences(getDb(), actor.userId, input), 200, requestId);
});
