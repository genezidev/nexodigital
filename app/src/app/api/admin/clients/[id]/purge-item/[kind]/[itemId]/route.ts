import { route } from "@/server/http/handler";
import * as h from "@/server/http/handlers/purge";

export const GET = route<{ id: string; kind: string; itemId: string }>(async (req, { params, requestId }) => h.getItemPurge(req, params.id, params.kind, params.itemId, requestId));

export const POST = route<{ id: string; kind: string; itemId: string }>(async (req, { params, requestId }) => h.postItemPurge(req, params.id, params.kind, params.itemId, requestId));
