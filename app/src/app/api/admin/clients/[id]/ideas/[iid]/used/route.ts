import { adminCtx } from "@/server/http/api";
import { route } from "@/server/http/handler";
import * as h from "@/server/http/handlers/ideas";

export const POST = route<{ id: string; iid: string }>(async (req, { params, requestId }) => h.postIdeaUsed(await adminCtx(req, params.id), req, params.iid, requestId));
