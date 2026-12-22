import { adminCtx } from "@/server/http/api";
import { route } from "@/server/http/handler";
import * as h from "@/server/http/handlers/ideas";

export const PATCH = route<{ id: string; iid: string }>(async (req, { params, requestId }) => h.patchIdea(await adminCtx(req, params.id), req, params.iid, requestId));
export const DELETE = route<{ id: string; iid: string }>(async (req, { params, requestId }) => h.removeIdea(await adminCtx(req, params.id), params.iid, requestId));
