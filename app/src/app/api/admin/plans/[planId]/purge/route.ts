import { route } from "@/server/http/handler";
import * as h from "@/server/http/handlers/purge";

export const GET = route<{ planId: string }>(async (req, { params, requestId }) => h.getPlanPurge(req, params.planId, requestId));

export const POST = route<{ planId: string }>(async (req, { params, requestId }) => h.postPlanPurge(req, params.planId, requestId));
