import { adminCtx } from "@/server/http/api";
import { route } from "@/server/http/handler";
import * as h from "@/server/http/handlers/finance";

export const POST = route<{ id: string; inv: string }>(async (req, { params, requestId }) => {
  const a = await adminCtx(req, params.id);
  return h.postPayment(a, req, params.inv, requestId);
});
