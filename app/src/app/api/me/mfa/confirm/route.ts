import { route } from "@/server/http/handler";
import { postMfaConfirm } from "@/server/http/handlers/mfa";

export const POST = route(async (req, { requestId }) => postMfaConfirm(req, requestId));
