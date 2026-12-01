import { adminCtx } from "@/server/http/api";
import { route } from "@/server/http/handler";
import * as h from "@/server/http/handlers/improvements";

export const PATCH = route<{ id: string, iid: string }>(async (req, { params, requestId }) => h.patchImprovement(await adminCtx(req, params.id), req, params.iid, requestId));
