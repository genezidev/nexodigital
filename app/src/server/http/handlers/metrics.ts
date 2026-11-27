import "server-only";
import type { NextRequest } from "next/server";
import { accountBody, accountPatchBody, importBody, metricBody, publishBody } from "@/lib/schemas-metrics";
import { getDb } from "@/server/db/client";
import type { Authorized } from "@/server/http/api";
import { limitMutation, parseQuery, uuid } from "@/server/http/api";
import { parseBody } from "@/server/http/handler";
import { json } from "@/server/http/respond";
import { z } from "zod";
import { confirmImport, createAccount, exportMetricsCsv, previewImport, publishMetrics, recordMetric, setAccountActive } from "@/server/services/metrics";

// Indicadores (spec 0005, P1). Duas portas: a agencia escreve por cliente; o portal so exporta o publicado. O servico confere
// o papel (metric:*) e a RLS repete: o cliente nunca recebe rascunho.

export async function postAccount(a: Authorized, req: NextRequest, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  return json(await createAccount(getDb(), a.ctx, await parseBody(req, accountBody)), 201, requestId);
}
export async function patchAccount(a: Authorized, req: NextRequest, id: string, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  const { active } = await parseBody(req, accountPatchBody);
  return json(await setAccountActive(getDb(), a.ctx, uuid(id), active), 200, requestId);
}
export async function postMetric(a: Authorized, req: NextRequest, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  return json(await recordMetric(getDb(), a.ctx, await parseBody(req, metricBody)), 201, requestId);
}
export async function postImportPreview(a: Authorized, req: NextRequest, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  return json(await previewImport(getDb(), a.ctx, await parseBody(req, importBody)), 200, requestId);
}
export async function postImportConfirm(a: Authorized, req: NextRequest, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  return json(await confirmImport(getDb(), a.ctx, await parseBody(req, importBody)), 201, requestId);
}
export async function postPublish(a: Authorized, req: NextRequest, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  return json(await publishMetrics(getDb(), a.ctx, await parseBody(req, publishBody)), 200, requestId);
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v);
const exportQuery = z.object({ from: day.optional(), to: day.optional() });

/** CSV para baixar: a agencia leva tudo que e atual; o cliente, so o publicado (a RLS decide). */
export async function getExport(a: Authorized, req: NextRequest, requestId: string) {
  const q = parseQuery(req, exportQuery);
  const csv = await exportMetricsCsv(getDb(), a.ctx, q);
  return new Response(csv, {
    status: 200,
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="indicadores.csv"', "X-Request-Id": requestId, "Cache-Control": "no-store" },
  });
}
