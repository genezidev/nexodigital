import { adminCtx } from "@/server/http/api";
import { route } from "@/server/http/handler";
import * as h from "@/server/http/handlers/documents";

export const GET = route<{ id: string; cid: string }>(async (req, { params, requestId }) => {
  const a = await adminCtx(req, params.id);
  return h.getContractResponse(a, params.cid, requestId);
});

export const PATCH = route<{ id: string; cid: string }>(async (req, { params, requestId }) => {
  const a = await adminCtx(req, params.id);
  return h.patchContract(a, req, params.cid, requestId);
});
