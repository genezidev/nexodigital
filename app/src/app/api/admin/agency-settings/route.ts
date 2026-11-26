import { route } from "@/server/http/handler";
import * as h from "@/server/http/handlers/finance";

export const GET = route<Record<string, never>>(async (req, { requestId }) => h.getAgencySettings(req, requestId));

export const PUT = route<Record<string, never>>(async (req, { requestId }) => h.putAgencySettings(req, requestId));
