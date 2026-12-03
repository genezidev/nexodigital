import { adminCtx } from "@/server/http/api";
import { route } from "@/server/http/handler";
import * as h from "@/server/http/handlers/posts";

export const POST = route<{ id: string }>(async (req, { params, requestId }) => h.postPublishedPost(await adminCtx(req, params.id), req, requestId));
