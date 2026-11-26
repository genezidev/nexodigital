import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { err, http } from "./helpers/http";
import { api, makePhase2World, ownerDb, type Phase2World } from "./helpers/phase2";

// Financeiro, contratos e relatorios por HTTP real (app compilado): formato fechado das respostas, visibilidade por papel,
// idempotencia, CSRF, IDOR entre clientes e o fato de que dinheiro NAO existe na resposta de quem nao pode ver.

let x: Phase2World;
let admin: ReturnType<typeof api>;
let clientId: string;
const key = () => `chave-${randomUUID()}`;
const in10 = () => new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
const today = () => new Date().toISOString().slice(0, 10);
const MARK = "NOTA-INTERNA-HTTP-FIN";

beforeAll(async () => {
  x = await makePhase2World();
  admin = api(x.cookie.admin);
  clientId = x.w.clientA;
});

const body = (extra: Record<string, unknown> = {}) => ({ kind: "AVULSA", competenceYear: 2026, competenceMonth: 11, description: `Cobranca HTTP ${randomUUID().slice(0, 6)}`, amountCents: 120000, dueOn: in10(), boletoUrl: "https://boletos.exemplo.com.br/abc", pixEnabled: true, sharedNote: "Obrigado", internalNote: MARK, idempotencyKey: key(), ...extra });
const base = () => `/api/admin/clients/${clientId}`;

async function openInvoice(extra: Record<string, unknown> = {}) {
  const c = await admin.post(`${base()}/invoices`, body(extra));
  expect(c.status).toBe(201);
  const id = (c.json as { invoice: { id: string } }).invoice.id;
  expect((await admin.post(`${base()}/invoices/${id}/issue`, {})).status).toBe(200);
  return id;
}

describe("cobranca pela agencia", () => {
  it("cria rascunho com formato fechado; campo desconhecido, valor invalido e link http sao recusados (422)", async () => {
    const c = await admin.post(`${base()}/invoices`, body());
    expect(c.status).toBe(201);
    const inv = (c.json as { invoice: Record<string, unknown> }).invoice;
    expect(Object.keys(inv).sort()).toEqual(["amountCents", "balanceCents", "boletoUrl", "cancelledAt", "competenceMonth", "competenceYear", "createdAt", "description", "dueOn", "id", "issuedAt", "kind", "paidCents", "pixEnabled", "sharedNote", "status", "storedStatus"].sort());
    expect(inv.status).toBe("RASCUNHO");
    for (const extra of [{ clientId: x.w.clientB }, { status: "PAGA" }, { paidCents: 99999 }, { createdById: x.w.ownerA.id }, { amountCents: 0 }, { amountCents: 1.5 }, { amountCents: 100_000_001 }, { boletoUrl: "http://golpe.example/b" }, { dueOn: "2026-02-31" }, { idempotencyKey: "curta" }]) {
      const r = await admin.post(`${base()}/invoices`, body(extra));
      expect(r.status, JSON.stringify(extra)).toBe(422);
      err(r);
    }
  });

  it("emite, recebe pagamento parcial e total; acima do saldo 409; repetir o pedido nao duplica; estorno devolve o saldo", async () => {
    const id = await openInvoice({ amountCents: 120000 });
    const k = key();
    const p1 = await admin.post(`${base()}/invoices/${id}/payments`, { amountCents: 50000, paidOn: today(), method: "PIX", idempotencyKey: k });
    expect(p1.status).toBe(201);
    const again = await admin.post(`${base()}/invoices/${id}/payments`, { amountCents: 50000, paidOn: today(), method: "PIX", idempotencyKey: k });
    expect(again.status).toBe(200);
    expect((again.json as { paymentId: string; replayed: boolean })).toMatchObject({ paymentId: (p1.json as { paymentId: string }).paymentId, replayed: true });
    expect((await admin.post(`${base()}/invoices/${id}/payments`, { amountCents: 70001, paidOn: today(), method: "PIX", idempotencyKey: key() })).status).toBe(409);
    const detail = await admin.get(`${base()}/invoices/${id}`);
    expect((detail.json as { invoice: { status: string; balanceCents: number } }).invoice).toMatchObject({ status: "PARCIAL", balanceCents: 70000 });
    const rev = await admin.post(`${base()}/payments/${(p1.json as { paymentId: string }).paymentId}/reverse`, { reason: "Pagamento lancado na cobranca errada", idempotencyKey: key() });
    expect(rev.status).toBe(201);
    expect(((await admin.get(`${base()}/invoices/${id}`)).json as { invoice: { balanceCents: number } }).invoice.balanceCents).toBe(120000);
    expect((await admin.post(`${base()}/payments/${(p1.json as { paymentId: string }).paymentId}/reverse`, { reason: "Segundo estorno do mesmo pagamento", idempotencyKey: key() })).status).toBe(409);
    expect((await admin.post(`${base()}/invoices/${id}/payments`, { amountCents: 100, paidOn: today(), method: "PIX", idempotencyKey: key(), actorId: x.w.ownerA.id })).status).toBe(422); // actorId nao vem do corpo
  });

  it("20 pagamentos simultaneos por HTTP: passam exatamente 12 de R$ 100,00 numa cobranca de R$ 1.200,00", async () => {
    const id = await openInvoice({ amountCents: 120000 });
    const results = await Promise.all(Array.from({ length: 20 }, () => admin.post(`${base()}/invoices/${id}/payments`, { amountCents: 10000, paidOn: today(), method: "PIX", idempotencyKey: key() })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(12);
    expect(results.filter((r) => r.status === 409)).toHaveLength(8);
    expect(((await admin.get(`${base()}/invoices/${id}`)).json as { invoice: { status: string; paidCents: number } }).invoice).toMatchObject({ status: "PAGA", paidCents: 120000 });
  });
});

describe("quem ve o dinheiro", () => {
  it("o dono ve so cobranca emitida, sem a observacao interna; o colaborador recebe 403 sem valor algum na resposta", async () => {
    const draft = await admin.post(`${base()}/invoices`, body({ description: "RASCUNHO-HTTP-SECRETO" }));
    const draftId = (draft.json as { invoice: { id: string } }).invoice.id;
    const id = await openInvoice({ description: "EMITIDA-HTTP-VISIVEL" });

    const list = await http("/api/portal/finance", { cookie: x.cookie.ownerA });
    expect(list.status).toBe(200);
    expect(list.text).toContain("EMITIDA-HTTP-VISIVEL");
    expect(list.text).not.toContain("RASCUNHO-HTTP-SECRETO");
    expect((await http(`/api/portal/finance/${draftId}`, { cookie: x.cookie.ownerA })).status).toBe(404);

    const detail = await http(`/api/portal/finance/${id}`, { cookie: x.cookie.ownerA });
    expect(detail.status).toBe(200);
    expect(detail.text).not.toContain(MARK);
    expect(Object.keys(detail.json as object).sort()).toEqual(["invoice", "payments", "pix"]);

    for (const url of ["/api/portal/finance", `/api/portal/finance/${id}`, "/api/portal/contracts"]) {
      const r = await http(url, { cookie: x.cookie.collabA });
      expect(r.status, url).toBe(403);
      expect(r.text, url).not.toMatch(/amountCents|balanceCents|120000|EMITIDA-HTTP/);
    }
  });

  it("a equipe da agencia sem concessao recebe 403; com concessao le mas nao escreve; outro cliente recebe 404", async () => {
    const id = await openInvoice({ description: "EQUIPE-HTTP" });
    expect((await http(`${base()}/invoices`, { cookie: x.cookie.staffA })).status).toBe(403);
    expect((await http(`${base()}/invoices/${id}`, { cookie: x.cookie.staffA })).status).toBe(403);
    await ownerDb.clientMember.updateMany({ where: { clientId, userId: x.w.staffAssignedA.id }, data: { permissions: ["finance:read"] } });
    expect((await http(`${base()}/invoices`, { cookie: x.cookie.staffA })).status).toBe(200);
    expect((await http(`${base()}/invoices`, { method: "POST", cookie: x.cookie.staffA, body: body() })).status).toBe(403);
    expect((await http(`${base()}/invoices/${id}/issue`, { method: "POST", cookie: x.cookie.staffA, body: {} })).status).toBe(403);
    await ownerDb.clientMember.updateMany({ where: { clientId, userId: x.w.staffAssignedA.id }, data: { permissions: [] } });
    // dono do cliente B nao enxerga a cobranca do A (404 igual a inexistente); dono do A nao usa a porta da agencia
    expect((await http(`/api/portal/finance/${id}`, { cookie: x.cookie.ownerB })).status).toBe(404);
    expect((await http(`${base()}/invoices`, { cookie: x.cookie.ownerA })).status).toBeGreaterThanOrEqual(403);
    expect((await http(`${base()}/invoices`, { cookie: x.cookie.staffFree })).status).toBe(404);
  });

  it("sem sessao 401; outra origem (CSRF) nao cria nem paga; id malformado 404", async () => {
    expect((await http(`${base()}/invoices`)).status).toBe(401);
    expect((await http("/api/portal/finance")).status).toBe(401);
    const before = await ownerDb.invoice.count({ where: { clientId } });
    const csrf = await http(`${base()}/invoices`, { method: "POST", cookie: x.cookie.admin, origin: "https://outro-site.example", body: body() });
    expect(csrf.status).toBeGreaterThanOrEqual(400);
    expect(await ownerDb.invoice.count({ where: { clientId } })).toBe(before);
    expect((await admin.get(`${base()}/invoices/nao-e-uuid`)).status).toBe(404);
  });
});

describe("PIX, recibo e configuracoes", () => {
  it("so o ADMIN configura; chave invalida 422; o dono recebe o copia e cola com o saldo; recibo abre para o dono e nao para o colaborador", async () => {
    expect((await http("/api/admin/agency-settings", { method: "PUT", cookie: x.cookie.ownerA, body: { pix: null } })).status).toBeGreaterThanOrEqual(403);
    expect((await http("/api/admin/agency-settings", { cookie: x.cookie.staffA })).status).toBeGreaterThanOrEqual(403);
    const bad = await http("/api/admin/agency-settings", { method: "PUT", cookie: x.cookie.admin, body: { pix: { keyType: "CPF_CNPJ", key: "123", beneficiary: "Nexo", city: "Maceio" } } });
    expect(bad.status).toBe(422);
    const ok = await http("/api/admin/agency-settings", { method: "PUT", cookie: x.cookie.admin, body: { legalName: "Nexo Digital Ltda", document: "12.345.678/0001-95", city: "Maceio", pix: { keyType: "EMAIL", key: "Financeiro@Nexo.com.br", beneficiary: "Nexo Digital Ltda", city: "Maceio" } } });
    expect(ok.status).toBe(200);
    const got = await http("/api/admin/agency-settings", { cookie: x.cookie.admin });
    expect((got.json as { pix: { keyMasked: string } }).pix.keyMasked).toContain("***");

    const id = await openInvoice({ amountCents: 80000 });
    const pay = await admin.post(`${base()}/invoices/${id}/payments`, { amountCents: 30000, paidOn: today(), method: "PIX", reference: "E2E", idempotencyKey: key() });
    const paymentId = (pay.json as { paymentId: string }).paymentId;
    const d = await http(`/api/portal/finance/${id}`, { cookie: x.cookie.ownerA });
    const pix = (d.json as { pix: { code: string; amountCents: number; txid: string } }).pix;
    expect(pix.amountCents).toBe(50000); // saldo, nao o valor cheio
    expect(pix.code).toContain("5406500.00");
    expect(pix.code).toContain("financeiro@nexo.com.br");
    expect(pix.code.startsWith("000201")).toBe(true);

    const receipt = await http(`/api/portal/finance/payments/${paymentId}/receipt`, { cookie: x.cookie.ownerA });
    expect(receipt.status).toBe(200);
    expect(receipt.json).toMatchObject({ amountCents: 30000, amountInWords: "trezentos reais", remainingCents: 50000, cancelled: false, receiver: { name: "Nexo Digital Ltda" } });
    expect((await http(`/api/portal/finance/payments/${paymentId}/receipt`, { cookie: x.cookie.collabA })).status).toBe(403);
    expect((await http(`/api/portal/finance/payments/${paymentId}/receipt`, { cookie: x.cookie.ownerB })).status).toBe(404);
  });
});

describe("contratos e relatorios", () => {
  const DOC = "https://drive.google.com/file/d/abc/view";

  it("contrato: o dono ve so o compartilhado; colaborador 403; assinado exige evidencia", async () => {
    const created = await admin.post(`${base()}/contracts`, { title: "CONTRATO-HTTP", documentUrl: DOC });
    expect(created.status).toBe(201);
    const id = (created.json as { id: string }).id;
    expect((await http("/api/portal/contracts", { cookie: x.cookie.ownerA })).text).not.toContain("CONTRATO-HTTP");
    expect((await admin.patch(`${base()}/contracts/${id}`, { status: "ENVIADO", visibility: "COMPARTILHADO" })).status).toBe(200);
    expect((await http("/api/portal/contracts", { cookie: x.cookie.ownerA })).text).toContain("CONTRATO-HTTP");
    expect((await http("/api/portal/contracts", { cookie: x.cookie.collabA })).status).toBe(403);
    expect((await admin.patch(`${base()}/contracts/${id}`, { status: "ASSINADO" })).status).toBe(422);
    expect((await admin.patch(`${base()}/contracts/${id}`, { status: "ASSINADO", signedOn: today(), signedBy: "Maria Souza", signedEvidenceUrl: DOC })).status).toBe(200);
    expect((await admin.post(`${base()}/contracts`, { title: "x", documentUrl: "http://golpe.example/a", extra: 1 })).status).toBe(422);
  });

  it("relatorio: rascunho invisivel ao cliente; so o ADMIN publica; colaborador ve o publicado; publicado nao se edita", async () => {
    const c = await admin.post(`${base()}/reports`, { kind: "MENSAL", title: "RELATORIO-HTTP", periodStart: "2026-11-01", periodEnd: "2026-11-30", summary: "Resumo do mes", documentUrl: DOC });
    expect(c.status).toBe(201);
    const { reportId, versionId } = c.json as { reportId: string; versionId: string };
    expect((await http("/api/portal/reports", { cookie: x.cookie.ownerA })).text).not.toContain("RELATORIO-HTTP");
    expect((await http(`${base()}/report-versions/${versionId}/publish`, { method: "POST", cookie: x.cookie.staffA, body: {} })).status).toBeGreaterThanOrEqual(403);
    expect((await admin.post(`${base()}/report-versions/${versionId}/publish`, {})).status).toBe(200);
    for (const who of ["ownerA", "collabA"] as const) expect((await http("/api/portal/reports", { cookie: x.cookie[who] })).text, who).toContain("RELATORIO-HTTP");
    expect((await http(`/api/portal/reports/${reportId}`, { cookie: x.cookie.ownerB })).status).toBe(404);
    expect((await admin.put(`${base()}/report-versions/${versionId}`, { periodStart: "2026-11-01", periodEnd: "2026-11-30", summary: "Adulterado" })).status).toBe(409);
    expect((await admin.post(`${base()}/reports/${reportId}/versions`, {})).status).toBe(201);
    expect((await http("/api/portal/reports", { cookie: x.cookie.ownerA })).text).toContain("Resumo do mes");
  });
});
