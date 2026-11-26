import { adminCtx } from "@/server/http/api";
import { route } from "@/server/http/handler";
import * as h from "@/server/http/handlers/documents";

export const PUT = route<{ id: string; vid: string }>(async (req, { params, requestId }) => {
  const a = await adminCtx(req, params.id);
  return h.putReportDraft(a, req, params.vid, requestId);
});
