import { route } from "@/server/http/handler";
import { postTempPassword } from "@/server/http/handlers/support";

// Cria uma senha temporaria para a pessoa do cliente. So ADMIN.
export const POST = route<{ id: string; memberId: string }>((req, { params, requestId }) => postTempPassword(req, params.id, params.memberId, requestId));
