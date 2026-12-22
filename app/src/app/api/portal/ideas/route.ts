import { portalCtx } from "@/server/http/api";
import { route } from "@/server/http/handler";
import * as h from "@/server/http/handlers/ideas";

export const POST = route(async (req, { requestId }) => h.postIdea(await portalCtx(req), req, requestId));
