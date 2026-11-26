import { z } from "zod";
import { getDb } from "@/server/db/client";
import { requireAdmin } from "@/server/http/actor";
import { limitMutation, uuid } from "@/server/http/api";
import { parseBody, route } from "@/server/http/handler";
import { json } from "@/server/http/respond";
import { setStaffFinanceAccess } from "@/server/services/finance";

// Concede ou tira do STAFF (da equipe do cliente) a LEITURA do financeiro. So ADMIN; corpo estrito; nunca da escrita.
export const PUT = route<{ id: string; memberId: string }>(async (req, { params, requestId }) => {
  const actor = await requireAdmin(req.headers);
  await limitMutation("finance", actor.userId);
  const { allowed } = await parseBody(req, z.strictObject({ allowed: z.boolean() }));
  return json(await setStaffFinanceAccess(getDb(), actor, uuid(params.id), uuid(params.memberId), allowed), 200, requestId);
});
