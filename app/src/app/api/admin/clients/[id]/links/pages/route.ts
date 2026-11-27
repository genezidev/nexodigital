import { adminCtx } from "@/server/http/api";
import { route } from "@/server/http/handler";
import * as h from "@/server/http/handlers/links";

export const POST = route<{ id: string }>(async (req, { params, requestId }) => h.postLinkPage(await adminCtx(req, params.id), req, requestId));
