import "server-only";
import type { NextRequest } from "next/server";
import { publishedPostBody } from "@/lib/schemas-posts";
import { getDb } from "@/server/db/client";
import type { Authorized } from "@/server/http/api";
import { limitMutation, uuid } from "@/server/http/api";
import { parseBody } from "@/server/http/handler";
import { json } from "@/server/http/respond";
import { registerPublishedPost, removeRegisteredPost } from "@/server/services/contents";

// Registro de publicacao anterior ao portal (spec 0007): o servico confere o papel (content:write) e a RLS repete.
export async function postPublishedPost(a: Authorized, req: NextRequest, requestId: string) {
  await limitMutation("content-create", a.ctx.userId);
  return json(await registerPublishedPost(getDb(), a.ctx, await parseBody(req, publishedPostBody)), 201, requestId);
}

export async function postPublishedPostRemove(a: Authorized, contentId: string, requestId: string) {
  await limitMutation("content-create", a.ctx.userId);
  return json(await removeRegisteredPost(getDb(), a.ctx, uuid(contentId)), 200, requestId);
}
