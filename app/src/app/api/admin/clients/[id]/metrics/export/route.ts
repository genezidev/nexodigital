import { adminCtx } from "@/server/http/api";
import { route } from "@/server/http/handler";
import * as h from "@/server/http/handlers/metrics";

export const GET = route<{ id: string }>(async (req, { params, requestId }) => h.getExport(await adminCtx(req, params.id), req, requestId));
