import "server-only";
import type { NextRequest } from "next/server";
import { activeBody, buttonBody, linkMetricBody, linkPublishBody, pageBody } from "@/lib/schemas-links";
import { getDb } from "@/server/db/client";
import type { Authorized } from "@/server/http/api";
import { limitMutation } from "@/server/http/api";
import { parseBody } from "@/server/http/handler";
import { json } from "@/server/http/respond";
import { createLinkButton, createLinkPage, publishLinkMetrics, recordLinkMetric, setLinkActive } from "@/server/services/links";

// Central de links (spec 0005, P2): so a agencia escreve (o portal le pelas paginas do servidor). O servico confere o papel
// (link:*) e a RLS repete: o cliente nunca recebe rascunho.

export async function postLinkPage(a: Authorized, req: NextRequest, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  return json(await createLinkPage(getDb(), a.ctx, await parseBody(req, pageBody)), 201, requestId);
}
export async function postLinkButton(a: Authorized, req: NextRequest, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  return json(await createLinkButton(getDb(), a.ctx, await parseBody(req, buttonBody)), 201, requestId);
}
export async function patchLinkActive(a: Authorized, req: NextRequest, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  return json(await setLinkActive(getDb(), a.ctx, await parseBody(req, activeBody)), 200, requestId);
}
export async function postLinkMetric(a: Authorized, req: NextRequest, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  return json(await recordLinkMetric(getDb(), a.ctx, await parseBody(req, linkMetricBody)), 201, requestId);
}
export async function postLinkPublish(a: Authorized, req: NextRequest, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  return json(await publishLinkMetrics(getDb(), a.ctx, await parseBody(req, linkPublishBody)), 200, requestId);
}
