import { portalCtx } from "@/server/http/api";
import { route } from "@/server/http/handler";
import * as h from "@/server/http/handlers/finance";

export const GET = route<{ pay: string }>(async (req, { params, requestId }) => {
  const a = await portalCtx(req);
  return h.getReceipt(a, params.pay, requestId);
});
