import { getDb } from "@/server/db/client";
import { requireAdmin, requireStaffArea } from "@/server/http/actor";
import { toClientDetailDto } from "@/server/http/dto";
import { parseBody, route } from "@/server/http/handler";
import { clientStatusSchema } from "@/lib/schemas";
import { json } from "@/server/http/respond";
import { getClientDetail, setClientStatusAsAdmin } from "@/server/services/clients";

// O id da URL e so o ALVO. Quem decide e getClientDetail -> resolveTenantContext (banco):
// inexistente, malformado e "nao atribuido ao STAFF" respondem o mesmo 404; usuario de cliente recebe 403.
export const GET = route<{ id: string }>(async (req, { params, requestId }) => {
  const actor = await requireStaffArea(req.headers);
  const detail = await getClientDetail(getDb(), actor, params.id);
  return json(toClientDetailDto(detail), 200, requestId);
});

// Suspender, arquivar ou reativar (so ADMIN). O corpo so aceita o novo estado; nada e apagado (D-0028).
export const PATCH = route<{ id: string }>(async (req, { params, requestId }) => {
  const actor = await requireAdmin(req.headers);
  const { status } = await parseBody(req, clientStatusSchema.strict());
  const result = await setClientStatusAsAdmin(getDb(), actor, params.id, status);
  return json(result, 200, requestId);
});
