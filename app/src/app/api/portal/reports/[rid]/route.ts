import { portalCtx } from "@/server/http/api";
import { route } from "@/server/http/handler";
import * as h from "@/server/http/handlers/documents";

export const GET = route<{ rid: string }>(async (req, { params, requestId }) => {
  const a = await portalCtx(req);
  return h.getReportResponse(a, params.rid, requestId);
});
