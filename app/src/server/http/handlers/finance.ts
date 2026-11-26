import "server-only";
import type { NextRequest } from "next/server";
import { agencySettingsBody, invoiceBody, invoiceCancelBody, invoiceEditBody, invoiceListQuery, monthlyBody, monthlyQuery, paymentBody, reverseBody } from "@/lib/schemas-finance";
import { getDb } from "@/server/db/client";
import { requireAdmin } from "@/server/http/actor";
import type { Authorized } from "@/server/http/api";
import { limitMutation, parseQuery, uuid } from "@/server/http/api";
import { page } from "@/server/http/dto-fase2";
import { agencySettingsOut, invoiceDetailAgencyOut, invoiceDetailPortalOut, invoiceOut, monthlyPreviewOut, pixOut, receiptOut } from "@/server/http/dto-finance";
import { parseBody } from "@/server/http/handler";
import { json } from "@/server/http/respond";
import {
  cancelInvoice,
  createInvoice,
  createMonthlyInvoice,
  editInvoice,
  issueInvoice,
  loadAgencySettings,
  loadInvoiceDetail,
  loadInvoicePix,
  loadInvoices,
  loadReceipt,
  previewMonthlyInvoice,
  recordPayment,
  reversePayment,
  saveAgencySettings,
} from "@/server/services/finance";

// Financeiro (spec 0004, D-0029). Tres portas: agencia por cliente (/api/admin/clients/[id]/...), portal do dono
// (/api/portal/finance..., cliente vindo da SESSAO) e configuracoes da agencia (/api/admin/agency-settings, so ADMIN).
// As regras ficam no servico; aqui so se confere a forma da entrada e se limita a taxa. Nunca se abre o link do boleto.

// ---------- agencia ----------

export async function listInvoicesAdmin(a: Authorized, req: NextRequest, requestId: string) {
  const q = parseQuery(req, invoiceListQuery);
  const { items, total } = await loadInvoices(getDb(), a.ctx, q);
  return json(page(items.map((i) => invoiceOut.parse(i)), total, q.page, q.pageSize), 200, requestId);
}

export async function postInvoice(a: Authorized, req: NextRequest, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  const b = await parseBody(req, invoiceBody);
  const r = await createInvoice(getDb(), a.ctx, b);
  return json({ invoice: invoiceOut.parse(r.invoice), replayed: r.replayed }, r.replayed ? 200 : 201, requestId);
}

export async function getInvoiceAdmin(a: Authorized, id: string, requestId: string) {
  return json(invoiceDetailAgencyOut.parse(await loadInvoiceDetail(getDb(), a.ctx, uuid(id))), 200, requestId);
}

export async function patchInvoice(a: Authorized, req: NextRequest, id: string, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  const b = await parseBody(req, invoiceEditBody);
  await editInvoice(getDb(), a.ctx, uuid(id), b);
  return json(invoiceDetailAgencyOut.parse(await loadInvoiceDetail(getDb(), a.ctx, uuid(id))), 200, requestId);
}

export async function postIssue(a: Authorized, id: string, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  return json(await issueInvoice(getDb(), a.ctx, uuid(id)), 200, requestId);
}

export async function postCancel(a: Authorized, req: NextRequest, id: string, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  const b = await parseBody(req, invoiceCancelBody);
  return json(await cancelInvoice(getDb(), a.ctx, uuid(id), b.reason), 200, requestId);
}

export async function postPayment(a: Authorized, req: NextRequest, id: string, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  const b = await parseBody(req, paymentBody);
  const r = await recordPayment(getDb(), a.ctx, { invoiceId: uuid(id), ...b });
  return json(r, r.replayed ? 200 : 201, requestId);
}

export async function postReverse(a: Authorized, req: NextRequest, paymentId: string, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  const b = await parseBody(req, reverseBody);
  const r = await reversePayment(getDb(), a.ctx, uuid(paymentId), b.reason, b.idempotencyKey);
  return json(r, r.replayed ? 200 : 201, requestId);
}

export async function getMonthlyPreview(a: Authorized, req: NextRequest, requestId: string) {
  const q = parseQuery(req, monthlyQuery);
  return json(monthlyPreviewOut.parse(await previewMonthlyInvoice(getDb(), a.ctx, q.subscriptionId, q.year, q.month)), 200, requestId);
}

export async function postMonthly(a: Authorized, req: NextRequest, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  const b = await parseBody(req, monthlyBody);
  const r = await createMonthlyInvoice(getDb(), a.ctx, b.subscriptionId, b.year, b.month);
  return json({ invoice: invoiceOut.parse(r.invoice) }, 201, requestId);
}

export async function getReceipt(a: Authorized, paymentId: string, requestId: string) {
  return json(receiptOut.parse(await loadReceipt(getDb(), a.ctx, uuid(paymentId))), 200, requestId);
}

// ---------- portal (so o dono: o servico exige finance:read e a RLS repete) ----------

export async function listInvoicesPortal(a: Authorized, req: NextRequest, requestId: string) {
  const q = parseQuery(req, invoiceListQuery);
  const { items, total } = await loadInvoices(getDb(), a.ctx, q);
  return json(page(items.map((i) => invoiceOut.parse(i)), total, q.page, q.pageSize), 200, requestId);
}

export async function getInvoicePortal(a: Authorized, id: string, requestId: string) {
  const detail = await loadInvoiceDetail(getDb(), a.ctx, uuid(id));
  const pix = await loadInvoicePix(getDb(), a.ctx, uuid(id));
  // O esquema do portal nao tem o campo da observacao interna: ele e descartado mesmo que o servico o devolvesse.
  return json({ ...invoiceDetailPortalOut.parse(detail), pix: pix ? pixOut.parse(pix) : null }, 200, requestId);
}

// ---------- configuracoes da agencia (so ADMIN) ----------

export async function getAgencySettings(req: NextRequest, requestId: string) {
  const actor = await requireAdmin(req.headers);
  return json(agencySettingsOut.parse(await loadAgencySettings(getDb(), actor)), 200, requestId);
}

export async function putAgencySettings(req: NextRequest, requestId: string) {
  const actor = await requireAdmin(req.headers);
  await limitMutation("finance", actor.userId);
  const b = await parseBody(req, agencySettingsBody);
  const r = await saveAgencySettings(getDb(), actor, { legalName: b.legalName, document: b.document, city: b.city, pix: b.pix ?? null });
  return json({ ok: true, keyChanged: r.keyChanged }, 200, requestId);
}
