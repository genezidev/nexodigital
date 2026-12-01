import "server-only";
import type { NextRequest } from "next/server";
import { improvementBody, improvementEditBody, improvementEvidenceBody, improvementStatusBody, improvementVisibilityBody } from "@/lib/schemas-improvements";
import { getDb } from "@/server/db/client";
import type { Authorized } from "@/server/http/api";
import { limitMutation, uuid } from "@/server/http/api";
import { parseBody } from "@/server/http/handler";
import { json } from "@/server/http/respond";
import { addImprovementEvidence, createImprovement, editImprovement, setImprovementStatus, setImprovementVisibility } from "@/server/services/improvements";

// Melhorias (spec 0005, P3): so a agencia escreve (o portal le pelas paginas do servidor). O servico confere o papel
// (improvement:*) e a RLS repete: o cliente so recebe melhoria compartilhada e concluida.

export async function postImprovement(a: Authorized, req: NextRequest, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  return json(await createImprovement(getDb(), a.ctx, await parseBody(req, improvementBody)), 201, requestId);
}
export async function patchImprovement(a: Authorized, req: NextRequest, id: string, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  return json(await editImprovement(getDb(), a.ctx, uuid(id), await parseBody(req, improvementEditBody)), 200, requestId);
}
export async function postImprovementStatus(a: Authorized, req: NextRequest, id: string, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  return json(await setImprovementStatus(getDb(), a.ctx, uuid(id), await parseBody(req, improvementStatusBody)), 200, requestId);
}
export async function postImprovementEvidence(a: Authorized, req: NextRequest, id: string, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  return json(await addImprovementEvidence(getDb(), a.ctx, uuid(id), await parseBody(req, improvementEvidenceBody)), 201, requestId);
}
export async function postImprovementVisibility(a: Authorized, req: NextRequest, id: string, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  const { visibility } = await parseBody(req, improvementVisibilityBody);
  return json(await setImprovementVisibility(getDb(), a.ctx, uuid(id), visibility), 200, requestId);
}
