import { adminCtx } from "@/server/http/api";
import { route } from "@/server/http/handler";
import * as h from "@/server/http/handlers/finance";

export const GET = route<{ id: string; inv: string }>(async (req, { params, requestId }) => {
  const a = await adminCtx(req, params.id);
  return h.getInvoiceAdmin(a, params.inv, requestId);
});

export const PATCH = route<{ id: string; inv: string }>(async (req, { params, requestId }) => {
  const a = await adminCtx(req, params.id);
  return h.patchInvoice(a, req, params.inv, requestId);
});
