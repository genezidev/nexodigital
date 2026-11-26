import "server-only";
import type { NextRequest } from "next/server";
import { contractBody, contractPatchBody, contractVersionBody, reportBody, reportDraftBody } from "@/lib/schemas-finance";
import { getDb } from "@/server/db/client";
import type { Authorized } from "@/server/http/api";
import { limitMutation, uuid } from "@/server/http/api";
import { parseBody } from "@/server/http/handler";
import { json } from "@/server/http/respond";
import { addContractVersion, createContract, getContract, listContracts, updateContract } from "@/server/services/contracts";
import { createReport, editReportDraft, getReport, listReports, publishReportVersion, startNewReportVersion } from "@/server/services/reports";

// Contratos e relatorios (spec 0004). Mesmas duas portas (agencia por cliente e portal). O servico confere papel e a RLS
// repete: o dono ve contrato compartilhado, o colaborador nunca; o cliente ve so relatorio PUBLICADO. Documentos so por link.

export async function listContractsResponse(a: Authorized, requestId: string) {
  return json({ items: await listContracts(getDb(), a.ctx) }, 200, requestId);
}
export async function getContractResponse(a: Authorized, id: string, requestId: string) {
  return json(await getContract(getDb(), a.ctx, uuid(id)), 200, requestId);
}
export async function postContract(a: Authorized, req: NextRequest, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  return json(await createContract(getDb(), a.ctx, await parseBody(req, contractBody)), 201, requestId);
}
export async function patchContract(a: Authorized, req: NextRequest, id: string, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  return json(await updateContract(getDb(), a.ctx, uuid(id), await parseBody(req, contractPatchBody)), 200, requestId);
}
export async function postContractVersion(a: Authorized, req: NextRequest, id: string, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  return json(await addContractVersion(getDb(), a.ctx, uuid(id), await parseBody(req, contractVersionBody)), 201, requestId);
}

export async function listReportsResponse(a: Authorized, requestId: string) {
  return json({ items: await listReports(getDb(), a.ctx) }, 200, requestId);
}
export async function getReportResponse(a: Authorized, id: string, requestId: string) {
  return json(await getReport(getDb(), a.ctx, uuid(id)), 200, requestId);
}
export async function postReport(a: Authorized, req: NextRequest, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  return json(await createReport(getDb(), a.ctx, await parseBody(req, reportBody)), 201, requestId);
}
export async function postReportNewVersion(a: Authorized, id: string, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  return json(await startNewReportVersion(getDb(), a.ctx, uuid(id)), 201, requestId);
}
export async function putReportDraft(a: Authorized, req: NextRequest, versionId: string, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  return json(await editReportDraft(getDb(), a.ctx, uuid(versionId), await parseBody(req, reportDraftBody)), 200, requestId);
}
export async function postReportPublish(a: Authorized, versionId: string, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  return json(await publishReportVersion(getDb(), a.ctx, uuid(versionId)), 200, requestId);
}
