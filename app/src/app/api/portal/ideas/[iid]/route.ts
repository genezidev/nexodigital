import { portalCtx } from "@/server/http/api";
import { route } from "@/server/http/handler";
import * as h from "@/server/http/handlers/ideas";

export const PATCH = route<{ iid: string }>(async (req, { params, requestId }) => h.patchIdea(await portalCtx(req), req, params.iid, requestId));
export const DELETE = route<{ iid: string }>(async (req, { params, requestId }) => h.removeIdea(await portalCtx(req), params.iid, requestId));
