import { ForbiddenError } from "@/server/errors";
import { getDb } from "@/server/db/client";
import { requireActor } from "@/server/http/actor";
import { limitMutation } from "@/server/http/api";
import { route } from "@/server/http/handler";
import { json } from "@/server/http/respond";
import { exportMyData } from "@/server/services/my-data";

// "Baixar meus dados" (LGPD, spec 0013). Sempre os da propria sessao; no modo suporte e recusado.
export const GET = route(async (req, { requestId }) => {
  const actor = await requireActor(req.headers);
  if (actor.support) throw new ForbiddenError();
  await limitMutation("team", actor.userId);
  const res = json(await exportMyData(getDb(), actor.userId), 200, requestId);
  res.headers.set("Content-Disposition", 'attachment; filename="meus-dados-nexo.json"');
  return res;
});
