import { portalCtx } from "@/server/http/api";
import { route } from "@/server/http/handler";
import * as h from "@/server/http/handlers/metrics";

export const GET = route(async (req, { requestId }) => h.getExport(await portalCtx(req), req, requestId));
