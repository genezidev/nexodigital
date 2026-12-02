import { route } from "@/server/http/handler";
import * as h from "@/server/http/handlers/purge";

export const GET = route<{ id: string }>(async (req, { params, requestId }) => h.getClientPurge(req, params.id, requestId));

export const POST = route<{ id: string }>(async (req, { params, requestId }) => h.postClientPurge(req, params.id, requestId));
