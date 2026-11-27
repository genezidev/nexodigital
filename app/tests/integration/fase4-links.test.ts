import { beforeAll, describe, expect, it } from "vitest";
import { resolveTenantContext, type TenantContext } from "@/server/authorization/context";
import { withTenant } from "@/server/db/scope";
import { ConflictError, ForbiddenError } from "@/server/errors";
import { createLinkButton, createLinkPage, loadLinks, publishLinkMetrics, recordLinkMetric, setLinkActive } from "@/server/services/links";
import { civilDate } from "./helpers/dates";
import { makeStaffAssigned } from "./helpers/phase2";
import { appDb, makeWorld, ownerDb, type World } from "./helpers/world";

// Central de links (spec 0005, P2) contra o banco real: rascunho x publicado por papel, revisao, dado ausente, taxa de cliques
// com denominador, comparacao valida, UTM e destino so https, isolamento entre clientes e o gatilho que torna o valor imutavel.

let w: World;
let admin: TenantContext;
let staff: TenantContext;
let owner: TenantContext;
let collab: TenantContext;
let adminB: TenantContext;
let pageA: string;
let buttonA: string;
let pageB: string;

const ctxOf = (userId: string, clientId: string) => resolveTenantContext(appDb, { userId, activeClientId: clientId });
const OCT = { periodStart: "2026-10-01", periodEnd: "2026-10-31" };
const SEP = { periodStart: "2026-09-01", periodEnd: "2026-09-30" };

beforeAll(async () => {
  w = await makeWorld();
  const staffUser = await makeStaffAssigned(w.clientA, "staff-links");
  admin = await ctxOf(w.admin.id, w.clientA);
  adminB = await ctxOf(w.admin.id, w.clientB);
  staff = await ctxOf(staffUser.id, w.clientA);
  owner = await ctxOf(w.ownerA.id, w.clientA);
  collab = await ctxOf(w.collabA.id, w.clientA);
  pageA = (await createLinkPage(appDb, admin, { title: "Bio do cliente A", url: "https://links.exemplo.com.br/clientea" })).id;
  buttonA = (await createLinkButton(appDb, admin, { pageId: pageA, label: "WhatsApp", destinationUrl: "https://wa.me/5582999999999", origin: "bio do Instagram", utmSource: "instagram", utmMedium: "bio", utmCampaign: "nov26" })).id;
  pageB = (await createLinkPage(appDb, adminB, { title: "Bio B", url: "https://links.exemplo.com.br/clienteb" })).id;
});

const rec = (ctx: TenantContext, over: Record<string, unknown> = {}) =>
  recordLinkMetric(appDb, ctx, { pageId: pageA, buttonId: null, metricKey: "VISITAS", ...OCT, value: 2000, source: "Painel da ferramenta de links", ...over } as never);

describe("cadastro", () => {
  it("destino so https; UTM so com caracteres seguros; pagina e botao repetidos 409; STAFF escreve, dono nao", async () => {
    await expect(createLinkPage(appDb, admin, { title: "x", url: "http://inseguro.example" })).rejects.toMatchObject({ code: "INVALID_LINK" });
    await expect(createLinkPage(appDb, admin, { title: "x", url: "javascript:alert(1)" })).rejects.toMatchObject({ code: "INVALID_LINK" });
    await expect(createLinkPage(appDb, admin, { title: "Bio do cliente A", url: "https://links.exemplo.com.br/clientea" })).rejects.toBeInstanceOf(ConflictError);
    await expect(createLinkButton(appDb, admin, { pageId: pageA, label: "Site", destinationUrl: "https://exemplo.com.br", utmSource: "a b&x=1" })).rejects.toMatchObject({ code: "INVALID_UTM" });
    await expect(createLinkButton(appDb, admin, { pageId: pageA, label: "WhatsApp", destinationUrl: "https://wa.me/1" })).rejects.toBeInstanceOf(ConflictError);
    await expect(createLinkButton(appDb, admin, { pageId: pageB, label: "X", destinationUrl: "https://exemplo.com.br" })).rejects.toMatchObject({ status: 404 }); // pagina de outro cliente
    expect((await createLinkButton(appDb, staff, { pageId: pageA, label: "Site", destinationUrl: "https://exemplo.com.br" })).id).toBeTruthy();
    await expect(createLinkPage(appDb, owner, { title: "x", url: "https://exemplo.com.br" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createLinkButton(appDb, collab, { pageId: pageA, label: "Y", destinationUrl: "https://exemplo.com.br" })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("rascunho x publicado", () => {
  it("o cliente nao ve numero ate o ADMIN publicar; STAFF nao publica", async () => {
    await rec(staff, { value: 2000 });
    await rec(admin, { metricKey: "CLIQUES", value: 300 });
    await rec(admin, { metricKey: "CLIQUES", buttonId: buttonA, value: 120 });
    expect((await loadLinks(appDb, admin)).rows).toHaveLength(3);
    expect((await loadLinks(appDb, owner)).rows).toHaveLength(0);
    expect((await loadLinks(appDb, collab)).rows).toHaveLength(0);
    await expect(publishLinkMetrics(appDb, staff, { from: "2026-10-01", to: "2026-10-31" })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await publishLinkMetrics(appDb, admin, { from: "2026-10-01", to: "2026-10-31" })).published).toBe(3);
    for (const who of [owner, collab]) expect((await loadLinks(appDb, who)).rows).toHaveLength(3);
    expect((await loadLinks(appDb, await ctxOf(w.ownerB.id, w.clientB))).rows).toHaveLength(0);
    await expect(publishLinkMetrics(appDb, admin, { from: "2026-10-01", to: "2026-10-31" })).rejects.toMatchObject({ code: "NOTHING_TO_PUBLISH" });
  });

  it("a taxa de cliques traz o denominador: 300 cliques / 2.000 visitas = 15%", async () => {
    const rate = (await loadLinks(appDb, owner)).rates[0];
    expect(rate).toMatchObject({ pageId: pageA, clicks: 300, visits: 2000, percent: 15 });
  });
});

describe("revisao e regras do numero", () => {
  it("valor igual nao cria nada; diferente vira revisao 2 e o cliente continua vendo a publicada ate publicar de novo", async () => {
    expect((await rec(admin, { value: 2000 })).outcome).toBe("IGUAL");
    expect((await rec(admin, { value: 2500 })).outcome).toBe("REVISADO");
    expect((await loadLinks(appDb, owner)).rows.find((r) => r.metricKey === "VISITAS")?.value).toBe(2000);
    expect((await loadLinks(appDb, admin)).rows.find((r) => r.metricKey === "VISITAS")?.value).toBe(2500);
    await publishLinkMetrics(appDb, admin, { from: "2026-10-01", to: "2026-10-31" });
    const seen = (await loadLinks(appDb, owner)).rows.filter((r) => r.metricKey === "VISITAS");
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ value: 2500, revision: 2 });
  });

  it("recusas: fonte vazia, valor negativo ou decimal, futuro, data inexistente, visita de botao, botao de outra pagina, evidencia http", async () => {
    await expect(rec(admin, { source: " " })).rejects.toMatchObject({ code: "SOURCE_REQUIRED" });
    await expect(rec(admin, { value: -1 })).rejects.toMatchObject({ code: "INVALID_VALUE" });
    await expect(rec(admin, { value: 1.5 })).rejects.toMatchObject({ code: "INVALID_VALUE" });
    await expect(rec(admin, { periodEnd: "2999-01-01" })).rejects.toMatchObject({ code: "FUTURE_PERIOD" });
    await expect(rec(admin, { periodStart: "2026-02-31" })).rejects.toMatchObject({ code: "INVALID_DATE" });
    await expect(rec(admin, { buttonId: buttonA })).rejects.toMatchObject({ code: "VISITS_PAGE_ONLY" });
    await expect(rec(admin, { metricKey: "CLIQUES", buttonId: "00000000-0000-4000-8000-000000000000" })).rejects.toMatchObject({ status: 404 });
    await expect(rec(admin, { evidenceUrl: "http://x.example" })).rejects.toMatchObject({ code: "INVALID_LINK" });
    await expect(recordLinkMetric(appDb, admin, { pageId: pageB, metricKey: "VISITAS", ...OCT, value: 1, source: "x" })).rejects.toMatchObject({ status: 404 });
  });

  it("zero informado e guardado como zero; ausente nao tem linha", async () => {
    expect((await rec(admin, { metricKey: "CLIQUES", buttonId: buttonA, ...SEP, value: 0 })).outcome).toBe("CRIADO");
    expect((await loadLinks(appDb, admin)).rows.find((r) => r.periodStart === "2026-09-01")?.value).toBe(0);
    expect(await ownerDb.linkMetric.count({ where: { clientId: w.clientA, metricKey: "VISITAS", periodStart: new Date("2026-09-01T00:00:00Z") } })).toBe(0);
  });

  it("pagina desativada nao recebe numero novo", async () => {
    const extra = (await createLinkPage(appDb, admin, { title: "Antiga", url: "https://exemplo.com.br/antiga" })).id;
    await setLinkActive(appDb, admin, { kind: "page", id: extra, active: false });
    await expect(recordLinkMetric(appDb, admin, { pageId: extra, metricKey: "VISITAS", ...OCT, value: 1, source: "x" })).rejects.toMatchObject({ code: "PAGE_INACTIVE" });
  });
});

describe("painel: comparacao valida", () => {
  it("outubro x setembro compara; sem periodo equivalente publicado fica N/D com motivo", async () => {
    await rec(admin, { ...SEP, value: 1000 });
    await publishLinkMetrics(appDb, admin, { from: "2026-09-01", to: "2026-10-31" });
    const d = await loadLinks(appDb, owner);
    const visits = d.cards.find((c) => c.metricKey === "VISITAS")!;
    expect(visits.comparison).toMatchObject({ status: "OK", deltaPercent: 150 });
    const clicks = d.cards.find((c) => c.metricKey === "CLIQUES" && c.accountId === `${pageA}:pagina`)!;
    expect(clicks.comparison).toEqual({ status: "ND", reason: "SEM_ANTERIOR" });
  });
});

describe("gatilho do banco", () => {
  it("o valor nao muda nem com acesso do dono do banco; publicado nao volta a rascunho; STAFF nao publica por SQL; sem DELETE para o app", async () => {
    const row = await ownerDb.linkMetric.findFirstOrThrow({ where: { clientId: w.clientA, isCurrent: true, publishedAt: { not: null } } });
    await expect(ownerDb.linkMetric.update({ where: { id: row.id }, data: { value: 999999 } })).rejects.toThrow();
    await expect(ownerDb.linkMetric.update({ where: { id: row.id }, data: { publishedAt: null, publishedById: null } })).rejects.toThrow();
    await rec(admin, { metricKey: "CLIQUES", periodStart: civilDate(-3), periodEnd: civilDate(-1), value: 4 });
    const draft = await ownerDb.linkMetric.findFirstOrThrow({ where: { clientId: w.clientA, publishedAt: null } });
    await expect(withTenant(appDb, staff, (s) => s.tx.linkMetric.update({ where: { id: draft.id }, data: { publishedAt: new Date(), publishedById: staff.userId } }))).rejects.toThrow();
    await expect(withTenant(appDb, admin, (s) => s.tx.$executeRaw`DELETE FROM link_metrics WHERE client_id = ${w.clientA}::uuid`)).rejects.toThrow();
    const n = await withTenant(appDb, owner, (s) => s.tx.$queryRaw<{ c: number }[]>`SELECT count(*)::int AS c FROM link_metrics WHERE published_at IS NULL`);
    expect(n[0].c).toBe(0);
  });

  it("botao de OUTRA pagina do mesmo cliente e recusado pelo banco mesmo por SQL direto", async () => {
    const other = (await createLinkPage(appDb, admin, { title: "Segunda pagina", url: "https://exemplo.com.br/segunda" })).id;
    const otherButton = (await createLinkButton(appDb, admin, { pageId: other, label: "Do outro", destinationUrl: "https://exemplo.com.br/x" })).id;
    await expect(ownerDb.$executeRaw`INSERT INTO link_metrics (client_id, page_id, button_id, metric_key, period_start, period_end, value, source, created_by_id) VALUES (${w.clientA}::uuid, ${pageA}::uuid, ${otherButton}::uuid, 'CLIQUES', '2026-08-01', '2026-08-31', 1, 'x', ${w.admin.id}::uuid)`).rejects.toThrow();
  });

  it("visitas de botao e botao de outra pagina sao recusados pelo banco mesmo por SQL direto", async () => {
    await expect(ownerDb.$executeRaw`INSERT INTO link_metrics (client_id, page_id, button_id, metric_key, period_start, period_end, value, source, created_by_id) VALUES (${w.clientA}::uuid, ${pageA}::uuid, ${buttonA}::uuid, 'VISITAS', '2026-10-01', '2026-10-31', 1, 'x', ${w.admin.id}::uuid)`).rejects.toThrow();
  });
});
