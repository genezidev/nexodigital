import { adminCtx } from "@/server/http/api";
import { route } from "@/server/http/handler";
import * as h from "@/server/http/handlers/improvements";

export const POST = route<{ id: string, iid: string }>(async (req, { params, requestId }) => h.postImprovementVisibility(await adminCtx(req, params.id), req, params.iid, requestId));
