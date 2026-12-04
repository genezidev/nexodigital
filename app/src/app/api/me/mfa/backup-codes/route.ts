import { route } from "@/server/http/handler";
import { postMfaBackupCodes } from "@/server/http/handlers/mfa";

export const POST = route(async (req, { requestId }) => postMfaBackupCodes(req, requestId));
