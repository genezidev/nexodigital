import { adminCtx } from "@/server/http/api";
import { route } from "@/server/http/handler";
import * as h from "@/server/http/handlers/meetings";

export const PATCH = route<{ id: string, mid: string, tid: string }>(async (req, { params, requestId }) => h.patchMeetingTask(await adminCtx(req, params.id), req, params.mid, params.tid, requestId));
