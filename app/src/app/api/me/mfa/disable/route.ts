import { route } from "@/server/http/handler";
import { postMfaDisable } from "@/server/http/handlers/mfa";

export const POST = route(async (req, { requestId }) => postMfaDisable(req, requestId));
