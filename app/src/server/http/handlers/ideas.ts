import "server-only";
import type { NextRequest } from "next/server";
import { ideaBody, ideaUseBody } from "@/lib/schemas-ideas";
import { getDb } from "@/server/db/client";
import type { Authorized } from "@/server/http/api";
import { limitMutation, uuid } from "@/server/http/api";
import { parseBody } from "@/server/http/handler";
import { json } from "@/server/http/respond";
import { createIdea, deleteIdea, editIdea, setIdeaUsed } from "@/server/services/ideas";

// Banco de ideias (spec 0012): o mesmo tratamento serve a agencia e o portal; o papel e conferido no servico e na RLS.

export async function postIdea(a: Authorized, req: NextRequest, requestId: string) {
  await limitMutation("content-create", a.ctx.userId);
  return json(await createIdea(getDb(), a.ctx, await parseBody(req, ideaBody)), 201, requestId);
}
export async function patchIdea(a: Authorized, req: NextRequest, id: string, requestId: string) {
  await limitMutation("content-create", a.ctx.userId);
  return json(await editIdea(getDb(), a.ctx, uuid(id), await parseBody(req, ideaBody)), 200, requestId);
}
export async function removeIdea(a: Authorized, id: string, requestId: string) {
  await limitMutation("content-create", a.ctx.userId);
  return json(await deleteIdea(getDb(), a.ctx, uuid(id)), 200, requestId);
}
export async function postIdeaUsed(a: Authorized, req: NextRequest, id: string, requestId: string) {
  await limitMutation("content-create", a.ctx.userId);
  return json(await setIdeaUsed(getDb(), a.ctx, uuid(id), await parseBody(req, ideaUseBody)), 200, requestId);
}
