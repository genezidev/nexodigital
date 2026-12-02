import { route } from "@/server/http/handler";
import * as h from "@/server/http/handlers/planning";

export const PATCH = route<{ planId: string }>(async (req, { params, requestId }) => h.patchPlan(req, params.planId, requestId));
