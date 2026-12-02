import { route } from "@/server/http/handler";
import { postSupportStop } from "@/server/http/handlers/support";

// Encerra o acesso de suporte e devolve o administrador a propria sessao. Unica escrita aceita no modo suporte.
export const POST = route((req, { requestId }) => postSupportStop(req, requestId), { allowInSupport: true });
