import { adminCtx } from "@/server/http/api";
import { route } from "@/server/http/handler";
import * as h from "@/server/http/handlers/reminders";

export const POST = route<{ id: string; reminderId: string }>(async (req, { params, requestId }) => h.postReminderSendNow(await adminCtx(req, params.id), params.reminderId, requestId));
