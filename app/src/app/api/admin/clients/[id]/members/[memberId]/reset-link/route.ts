import { route } from "@/server/http/handler";
import { postResetLink } from "@/server/http/handlers/support";

// Envia o link de redefinicao de senha ao e-mail da pessoa. So ADMIN.
export const POST = route<{ id: string; memberId: string }>((req, { params, requestId }) => postResetLink(req, params.id, params.memberId, requestId));
