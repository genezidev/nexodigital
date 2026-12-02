import { route } from "@/server/http/handler";
import { postSupportStart } from "@/server/http/handlers/support";

// Abre o acesso de suporte (somente leitura) como a pessoa. So ADMIN.
export const POST = route<{ id: string; memberId: string }>((req, { params, requestId }) => postSupportStart(req, params.id, params.memberId, requestId));
