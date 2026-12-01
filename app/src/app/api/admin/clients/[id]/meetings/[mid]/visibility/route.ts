import { adminCtx } from "@/server/http/api";
import { route } from "@/server/http/handler";
import * as h from "@/server/http/handlers/meetings";

export const POST = route<{ id: string, mid: string }>(async (req, { params, requestId }) => h.postMeetingVisibility(await adminCtx(req, params.id), req, params.mid, requestId));
