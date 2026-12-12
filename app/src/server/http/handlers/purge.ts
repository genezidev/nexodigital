import "server-only";
import type { NextRequest } from "next/server";
import { purgeBody, purgeItemBody } from "@/lib/schemas-fase2";
import { getDb } from "@/server/db/client";
import { requireAdmin } from "@/server/http/actor";
import { adminCtx, uuid } from "@/server/http/api";
import { parseBody } from "@/server/http/handler";
import { json } from "@/server/http/respond";
import { previewClientPurge, previewItemPurge, previewPlanPurge, previewPlanVersionPurge, previewSubscriptionPurge, purgeClient, purgeItem, purgePlan, purgePlanVersion, purgeSubscription } from "@/server/services/purge";

// Exclusao definitiva: GET mostra o que sairia (ensaio desfeito pelo banco); POST apaga, com o nome digitado. So ADMIN.

export async function getClientPurge(req: NextRequest, clientId: string, requestId: string) {
  const actor = await requireAdmin(req.headers);
  return json(await previewClientPurge(getDb(), actor, uuid(clientId)), 200, requestId);
}

export async function postClientPurge(req: NextRequest, clientId: string, requestId: string) {
  const actor = await requireAdmin(req.headers);
  const b = await parseBody(req, purgeBody);
  return json({ ok: true, ...(await purgeClient(getDb(), actor, uuid(clientId), b.confirm)) }, 200, requestId);
}

export async function getPlanPurge(req: NextRequest, planId: string, requestId: string) {
  const actor = await requireAdmin(req.headers);
  return json(await previewPlanPurge(getDb(), actor, uuid(planId)), 200, requestId);
}

export async function postPlanPurge(req: NextRequest, planId: string, requestId: string) {
  const actor = await requireAdmin(req.headers);
  const b = await parseBody(req, purgeBody);
  return json({ ok: true, ...(await purgePlan(getDb(), actor, uuid(planId), b.confirm)) }, 200, requestId);
}

export async function getPlanVersionPurge(req: NextRequest, planId: string, requestId: string) {
  const actor = await requireAdmin(req.headers);
  return json(await previewPlanVersionPurge(getDb(), actor, uuid(planId)), 200, requestId);
}

export async function postPlanVersionPurge(req: NextRequest, planId: string, requestId: string) {
  const actor = await requireAdmin(req.headers);
  const b = await parseBody(req, purgeBody);
  return json({ ok: true, ...(await purgePlanVersion(getDb(), actor, uuid(planId), b.confirm)) }, 200, requestId);
}

export async function getItemPurge(req: NextRequest, clientId: string, kind: string, itemId: string, requestId: string) {
  const a = await adminCtx(req, clientId);
  return json(await previewItemPurge(getDb(), a.actor, a.ctx, kind, uuid(itemId)), 200, requestId);
}

export async function postItemPurge(req: NextRequest, clientId: string, kind: string, itemId: string, requestId: string) {
  const a = await adminCtx(req, clientId);
  const b = await parseBody(req, purgeItemBody);
  return json({ ok: true, ...(await purgeItem(getDb(), a.actor, a.ctx, kind, uuid(itemId), b.confirm)) }, 200, requestId);
}

export async function getSubscriptionPurge(req: NextRequest, clientId: string, subscriptionId: string, requestId: string) {
  const a = await adminCtx(req, clientId);
  return json(await previewSubscriptionPurge(getDb(), a.actor, a.ctx, uuid(subscriptionId)), 200, requestId);
}

export async function postSubscriptionPurge(req: NextRequest, clientId: string, subscriptionId: string, requestId: string) {
  const a = await adminCtx(req, clientId);
  const b = await parseBody(req, purgeBody);
  return json({ ok: true, ...(await purgeSubscription(getDb(), a.actor, a.ctx, uuid(subscriptionId), b.confirm)) }, 200, requestId);
}
