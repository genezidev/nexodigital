import { adminCtx } from "@/server/http/api";
import { route } from "@/server/http/handler";
import * as h from "@/server/http/handlers/posts";

export const POST = route<{ id: string; contentId: string }>(async (_req, { params, requestId }) => h.postPublishedPostRemove(await adminCtx(_req, params.id), params.contentId, requestId));
