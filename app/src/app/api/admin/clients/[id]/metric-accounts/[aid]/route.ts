import { adminCtx } from "@/server/http/api";
import { route } from "@/server/http/handler";
import * as h from "@/server/http/handlers/metrics";

export const PATCH = route<{ id: string; aid: string }>(async (req, { params, requestId }) => h.patchAccount(await adminCtx(req, params.id), req, params.aid, requestId));
