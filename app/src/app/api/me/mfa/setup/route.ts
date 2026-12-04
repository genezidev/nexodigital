import { route } from "@/server/http/handler";
import { postMfaSetup } from "@/server/http/handlers/mfa";

export const POST = route(async (req, { requestId }) => postMfaSetup(req, requestId));
