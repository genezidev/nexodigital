import { route } from "@/server/http/handler";
import * as h from "@/server/http/handlers/purge";

export const GET = route<{ id: string; sid: string }>(async (req, { params, requestId }) => h.getSubscriptionPurge(req, params.id, params.sid, requestId));

export const POST = route<{ id: string; sid: string }>(async (req, { params, requestId }) => h.postSubscriptionPurge(req, params.id, params.sid, requestId));
