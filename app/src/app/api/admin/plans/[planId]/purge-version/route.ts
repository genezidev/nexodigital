import { route } from "@/server/http/handler";
import * as h from "@/server/http/handlers/purge";

export const GET = route<{ planId: string }>(async (req, { params, requestId }) => h.getPlanVersionPurge(req, params.planId, requestId));

export const POST = route<{ planId: string }>(async (req, { params, requestId }) => h.postPlanVersionPurge(req, params.planId, requestId));
