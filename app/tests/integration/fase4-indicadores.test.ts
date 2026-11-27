import { beforeAll, describe, expect, it } from "vitest";
import { resolveTenantContext, type TenantContext } from "@/server/authorization/context";
import { withTenant } from "@/server/db/scope";
import type { ColumnMapping } from "@/server/domain/metric-csv";
import { ConflictError, DomainRuleError, ForbiddenError } from "@/server/errors";
import { confirmImport, createAccount, exportMetricsCsv, loadMetrics, previewImport, publishMetrics, recordMetric } from "@/server/services/metrics";
import { appDb, makeWorld, ownerDb, type World } from "./helpers/world";
import { makeStaffAssigned } from "./helpers/phase2";

// Indicadores (spec 0005, P1) contra o banco real: rascunho x publicado por papel, revisao sem perder a anterior, dado
// ausente (sem linha), importacao tudo-ou-nada e sem duplicar, comparacao no painel, isolamento entre clientes e o gatilho
// que torna o valor imutavel.

let w: World;
let admin: TenantContext;
let staff: TenantContext;
let owner: TenantContext;
let collab: TenantContext;
let adminB: TenantContext;
let accountA: string;
let accountB: string;

const ctxOf = (userId: string, clientId: string) => resolveTenantContext(appDb, { userId, activeClientId: clientId });
const map: ColumnMapping = { metric: "metrica", fixedMetric: null, periodStart: "inicio", periodEnd: "fim", value: "valor" };
const csv = (...lines: string[]) => ["metrica,inicio,fim,valor", ...lines].join("\n");
const imp = (text: string, accountId = accountA, source = "Instagram Insights") => ({ accountId, source, fileName: "insights.csv", csv: text, mapping: map, origin: "TOTAL" as const });

const OUT = { periodStart: "2026-10-01", periodEnd: "2026-10-31" };
const SEP = { periodStart: "2026-09-01", periodEnd: "2026-09-30" };

beforeAll(async () => {
  w = await makeWorld();
  const staffUser = await makeStaffAssigned(w.clientA, "staff-ind");
  admin = await ctxOf(w.admin.id, w.clientA);
  adminB = await ctxOf(w.admin.id, w.clientB);
  staff = await ctxOf(staffUser.id, w.clientA);
  owner = await ctxOf(w.ownerA.id, w.clientA);
  collab = await ctxOf(w.collabA.id, w.clientA);
  accountA = (await createAccount(appDb, admin, { network: "INSTAGRAM", handle: "@clientea" })).id;
  accountB = (await createAccount(appDb, adminB, { network: "INSTAGRAM", handle: "@clienteb" })).id;
});

const rec = (ctx: TenantContext, over: Record<string, unknown> = {}) =>
  recordMetric(appDb, ctx, { accountId: accountA, metricKey: "VISUALIZACOES", origin: "TOTAL", ...OUT, value: 1000, source: "Instagram Insights", ...over } as never);

describe("rascunho x publicado", () => {
  it("o que a agencia registra e rascunho: o cliente nao ve nada ate o ADMIN publicar", async () => {
    await rec(staff, { value: 1000 });
    await rec(admin, { metricKey: "SEGUIDORES", periodStart: "2026-10-31", periodEnd: "2026-10-31", value: 4777 });
    expect((await loadMetrics(appDb, admin)).rows.length).toBe(2);
    expect((await loadMetrics(appDb, staff)).rows.length).toBe(2);
    expect((await loadMetrics(appDb, owner)).rows).toHaveLength(0);
    expect((await loadMetrics(appDb, collab)).rows).toHaveLength(0);
    expect((await loadMetrics(appDb, owner)).updatedAt).toBeNull();
  });

  it("STAFF nao publica nem confirma importacao; colaborador e dono nao escrevem", async () => {
    await expect(publishMetrics(appDb, staff, { from: "2026-10-01", to: "2026-10-31" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(confirmImport(appDb, staff, imp(csv("Alcance,2026-10-01,2026-10-31,50")))).rejects.toBeInstanceOf(ForbiddenError);
    await expect(rec(owner)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(rec(collab)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createAccount(appDb, owner, { network: "INSTAGRAM", handle: "@x" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("o ADMIN publica; o cliente passa a ver (dono e colaborador) com a data de atualizacao; nada de outro cliente", async () => {
    const r = await publishMetrics(appDb, admin, { from: "2026-10-01", to: "2026-10-31" });
    expect(r.published).toBe(2);
    for (const who of [owner, collab]) {
      const d = await loadMetrics(appDb, who);
      expect(d.rows.map((x) => x.metricKey).sort()).toEqual(["SEGUIDORES", "VISUALIZACOES"]);
      expect(d.updatedAt).not.toBeNull();
      expect(d.rows.every((x) => x.published)).toBe(true);
    }
    expect((await loadMetrics(appDb, await ctxOf(w.ownerB.id, w.clientB))).rows).toHaveLength(0);
    await expect(publishMetrics(appDb, admin, { from: "2026-10-01", to: "2026-10-31" })).rejects.toMatchObject({ code: "NOTHING_TO_PUBLISH" });
  });
});

describe("revisao: nunca sobrescreve em silencio", () => {
  it("valor igual nao cria nada; valor diferente cria revisao 2 e a publicada continua valendo ate publicar a nova", async () => {
    expect((await rec(admin, { value: 1000 })).outcome).toBe("IGUAL");
    expect((await rec(admin, { value: 1200, note: "corrigido" })).outcome).toBe("REVISADO");
    const rows = await ownerDb.metricSnapshot.findMany({ where: { clientId: w.clientA, metricKey: "VISUALIZACOES", periodStart: new Date("2026-10-01T00:00:00Z") }, orderBy: { revision: "asc" } });
    expect(rows.map((r) => [r.revision, Number(r.value), r.isCurrent])).toEqual([[1, 1000, false], [2, 1200, true]]);
    expect(rows[1].supersedesId).toBe(rows[0].id);
    // o cliente continua vendo 1000 (publicado); o admin ve 1200 (rascunho)
    expect((await loadMetrics(appDb, owner)).rows.find((r) => r.metricKey === "VISUALIZACOES")?.value).toBe(1000);
    expect((await loadMetrics(appDb, admin)).rows.find((r) => r.metricKey === "VISUALIZACOES")?.value).toBe(1200);
    await publishMetrics(appDb, admin, { from: "2026-10-01", to: "2026-10-31" });
    const seen = (await loadMetrics(appDb, owner)).rows.filter((r) => r.metricKey === "VISUALIZACOES");
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ value: 1200, revision: 2 });
  });
});

describe("regras do registro", () => {
  it("fonte obrigatoria, valor invalido, periodo no futuro, foto de um dia e evidencia so com https", async () => {
    await expect(rec(admin, { source: "  " })).rejects.toMatchObject({ code: "SOURCE_REQUIRED" });
    await expect(rec(admin, { value: -1 })).rejects.toMatchObject({ code: "INVALID_VALUE" });
    await expect(rec(admin, { value: 1.5 })).rejects.toMatchObject({ code: "INVALID_VALUE" });
    await expect(rec(admin, { periodStart: "2026-11-01", periodEnd: "2999-12-31" })).rejects.toMatchObject({ code: "FUTURE_PERIOD" });
    await expect(rec(admin, { metricKey: "SEGUIDORES", periodStart: "2026-10-01", periodEnd: "2026-10-31", value: 5 })).rejects.toMatchObject({ code: "SNAPSHOT_ONE_DAY" });
    await expect(rec(admin, { periodStart: "2026-10-31", periodEnd: "2026-10-01" })).rejects.toBeInstanceOf(DomainRuleError);
    await expect(rec(admin, { periodStart: "2026-02-31", periodEnd: "2026-10-31" })).rejects.toMatchObject({ code: "INVALID_DATE" });
    await expect(publishMetrics(appDb, admin, { from: "2026-02-31", to: "2026-10-31" })).rejects.toMatchObject({ code: "INVALID_DATE" });
    await expect(rec(admin, { evidenceUrl: "http://golpe.example/x" })).rejects.toBeInstanceOf(DomainRuleError);
  });

  it("canal de outro cliente e recusado (404) e o valor zero informado e guardado como zero", async () => {
    await expect(rec(admin, { accountId: accountB })).rejects.toMatchObject({ status: 404 });
    expect((await rec(admin, { metricKey: "CLIQUES_LINK", value: 0 })).outcome).toBe("CRIADO");
    expect((await loadMetrics(appDb, admin)).rows.find((r) => r.metricKey === "CLIQUES_LINK")?.value).toBe(0);
  });
});

describe("importacao CSV", () => {
  it("previa nao grava; erro numa linha recusa o arquivo todo e nada e gravado", async () => {
    const before = await ownerDb.metricSnapshot.count({ where: { clientId: w.clientA } });
    const bad = csv("Alcance,2026-10-01,2026-10-31,500", "Curtidas,2026-13-01,2026-10-31,5");
    const prev = await previewImport(appDb, staff, imp(bad));
    expect(prev.errors).toHaveLength(1);
    expect(prev.errors[0].line).toBe(3);
    expect(prev.counts.novo).toBe(1);
    expect(await ownerDb.metricSnapshot.count({ where: { clientId: w.clientA } })).toBe(before);
    await expect(confirmImport(appDb, admin, imp(bad))).rejects.toMatchObject({ code: "IMPORT_HAS_ERRORS" });
    expect(await ownerDb.metricSnapshot.count({ where: { clientId: w.clientA } })).toBe(before);
    expect(await ownerDb.metricImport.count({ where: { clientId: w.clientA } })).toBe(0);
  });

  it("confirma: cria, revisa e ignora igual; celula vazia fica ausente (sem linha); o mesmo arquivo nao entra duas vezes", async () => {
    const file = csv("Alcance,2026-09-01,2026-09-30,500", "Visualizações,2026-10-01,2026-10-31,1.200", "Visualizações,2026-09-01,2026-09-30,800", "Interações,2026-09-01,2026-09-30,");
    const prev = await previewImport(appDb, staff, imp(file));
    expect(prev.counts).toEqual({ novo: 2, revisao: 0, igual: 1 });
    expect(prev.absent).toBe(1);
    const r = await confirmImport(appDb, admin, imp(file));
    expect(r).toMatchObject({ created: 2, revised: 0, unchanged: 1, absent: 1 });
    expect(await ownerDb.metricSnapshot.count({ where: { clientId: w.clientA, metricKey: "INTERACOES" } })).toBe(0); // nao virou zero
    await expect(confirmImport(appDb, admin, imp(file))).rejects.toBeInstanceOf(ConflictError);
    expect((await previewImport(appDb, admin, imp(file))).alreadyImported).toBe(true);
    // arquivo novo com valor diferente para o mesmo periodo = revisao
    const rev = await confirmImport(appDb, admin, imp(csv("Alcance,2026-09-01,2026-09-30,550")));
    expect(rev).toMatchObject({ created: 0, revised: 1 });
    const imports = await ownerDb.metricImport.findMany({ where: { clientId: w.clientA } });
    expect(imports).toHaveLength(2);
  });

  it("importacao para canal de outro cliente e recusada", async () => {
    await expect(confirmImport(appDb, admin, imp(csv("Alcance,2026-08-01,2026-08-31,5"), accountB))).rejects.toMatchObject({ status: 404 });
  });
});

describe("painel: comparacao valida", () => {
  it("cliente ve outubro x setembro com variacao; alcance sem anterior publicado fica N/D", async () => {
    await publishMetrics(appDb, admin, { from: "2026-09-01", to: "2026-10-31" });
    const d = await loadMetrics(appDb, owner);
    const views = d.cards.find((c) => c.metricKey === "VISUALIZACOES")!;
    expect(views.current.value).toBe(1200);
    expect(views.comparison).toMatchObject({ status: "OK", deltaPercent: 50 });
    const reach = d.cards.find((c) => c.metricKey === "ALCANCE")!;
    expect(reach.comparison).toEqual({ status: "ND", reason: "SEM_ANTERIOR" });
  });
});

describe("exportacao CSV", () => {
  it("o cliente exporta so o publicado; celula que comeca com = vira texto (sem formula)", async () => {
    await rec(admin, { metricKey: "COMENTARIOS", value: 7, source: "=HYPERLINK(1)" });
    const adminCsv = await exportMetricsCsv(appDb, admin);
    expect(adminCsv).toContain("'=HYPERLINK(1)");
    const clientCsv = await exportMetricsCsv(appDb, owner);
    expect(clientCsv).not.toContain("HYPERLINK"); // rascunho nao sai para o cliente
    expect(clientCsv.split("\r\n")[0]).toContain("metrica");
  });
});

describe("gatilho do banco", () => {
  it("o valor nao muda nem com acesso do dono do banco; publicado nao volta a rascunho; so o ADMIN publica", async () => {
    const row = await ownerDb.metricSnapshot.findFirstOrThrow({ where: { clientId: w.clientA, isCurrent: true, publishedAt: { not: null } } });
    await expect(ownerDb.metricSnapshot.update({ where: { id: row.id }, data: { value: 999999 } })).rejects.toThrow();
    await expect(ownerDb.metricSnapshot.update({ where: { id: row.id }, data: { publishedAt: null, publishedById: null } })).rejects.toThrow();
    await expect(ownerDb.metricSnapshot.update({ where: { id: row.id }, data: { isCurrent: false } })).resolves.toBeTruthy(); // so isso pode
    await expect(ownerDb.metricSnapshot.update({ where: { id: row.id }, data: { isCurrent: true } })).rejects.toThrow(); // e nao volta
    // STAFF tentando publicar direto no banco, driblando o servico
    await rec(admin, { metricKey: "CURTIDAS", value: 3 });
    const draft = await ownerDb.metricSnapshot.findFirstOrThrow({ where: { clientId: w.clientA, metricKey: "CURTIDAS" } });
    await expect(withTenant(appDb, staff, (s) => s.tx.metricSnapshot.update({ where: { id: draft.id }, data: { publishedAt: new Date(), publishedById: staff.userId } }))).rejects.toThrow();
  });

  it("o app nao consegue apagar nem a leitura do cliente alcanca rascunho por SQL direto", async () => {
    await expect(withTenant(appDb, admin, (s) => s.tx.$executeRaw`DELETE FROM metric_snapshots WHERE client_id = ${w.clientA}::uuid`)).rejects.toThrow();
    const n = await withTenant(appDb, owner, (s) => s.tx.$queryRaw<{ c: number }[]>`SELECT count(*)::int AS c FROM metric_snapshots WHERE published_at IS NULL`);
    expect(n[0].c).toBe(0);
  });
});
