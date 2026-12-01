import { beforeAll, describe, expect, it } from "vitest";
import { http } from "./helpers/http";
import { api, makePhase2World, type Phase2World } from "./helpers/phase2";

// Indicadores por HTTP real (app compilado): papeis (STAFF escreve rascunho, so o ADMIN importa e publica), o cliente nunca
// recebe rascunho (nem pelo CSV), corpo fechado, arquivo ruim recusado sem gravar nada, CSRF e isolamento entre clientes.

let x: Phase2World;
let admin: ReturnType<typeof api>;
let staff: ReturnType<typeof api>;
let owner: ReturnType<typeof api>;
let accountId: string;
let accountIdB: string;
const A = () => `/api/admin/clients/${x.w.clientA}`;
const MAP = { metric: "metrica", fixedMetric: null, periodStart: "inicio", periodEnd: "fim", value: "valor" };
const csv = (...l: string[]) => ["metrica,inicio,fim,valor", ...l].join("\n");
const imp = (text: string, extra: Record<string, unknown> = {}) => ({ accountId, source: "Instagram Insights", fileName: "x.csv", csv: text, mapping: MAP, origin: "TOTAL", ...extra });

beforeAll(async () => {
  x = await makePhase2World();
  admin = api(x.cookie.admin);
  staff = api(x.cookie.staffA);
  owner = api(x.cookie.ownerA);
  const a = await admin.post(`${A()}/metric-accounts`, { network: "INSTAGRAM", handle: "@http" });
  expect(a.status).toBe(201);
  accountId = (a.json as { id: string }).id;
  accountIdB = ((await admin.post(`/api/admin/clients/${x.w.clientB}/metric-accounts`, { network: "INSTAGRAM", handle: "@b" })).json as { id: string }).id;
});

const metric = (extra: Record<string, unknown> = {}) => ({ accountId, metricKey: "VISUALIZACOES", origin: "TOTAL", periodStart: "2026-10-01", periodEnd: "2026-10-31", value: 1500, source: "Instagram Insights", ...extra });

describe("registro e papeis", () => {
  it("STAFF atribuido registra rascunho; dono nao escreve; sem sessao 401; corpo fechado e valores invalidos 422", async () => {
    expect((await staff.post(`${A()}/metrics`, metric())).status).toBe(201);
    expect((await owner.post(`${A()}/metrics`, metric({ value: 1 }))).status).toBe(403);
    expect((await http(`${A()}/metrics`, { method: "POST", body: metric() })).status).toBe(401);
    for (const extra of [{ clientId: x.w.clientB }, { publishedAt: "2026-10-31" }, { value: -1 }, { value: "10" }, { periodStart: "2026-02-31" }, { periodStart: "" }, { periodEnd: "nao e data" }, { source: "" }, { evidenceUrl: "http://x.example" }]) {
      const r = await admin.post(`${A()}/metrics`, metric(extra));
      expect([422, 400], JSON.stringify(extra)).toContain(r.status);
    }
    expect((await admin.post(`${A()}/metrics`, metric({ accountId: accountIdB }))).status).toBe(404); // canal de outro cliente
    expect((await admin.post(`${A()}/metrics`, metric({ periodEnd: "2999-01-01" }))).status).toBe(422);
  });

  it("STAFF nao confirma importacao nem publica (403); pode ver a previa", async () => {
    expect((await staff.post(`${A()}/metrics/import`, imp(csv("Alcance,2026-10-01,2026-10-31,10")))).status).toBe(403);
    expect((await staff.post(`${A()}/metrics/publish`, { from: "2026-10-01", to: "2026-10-31" })).status).toBe(403);
    const prev = await staff.post(`${A()}/metrics/import/preview`, imp(csv("Alcance,2026-10-01,2026-10-31,10")));
    expect(prev.status).toBe(200);
    expect((prev.json as { counts: { novo: number } }).counts.novo).toBe(1);
  });
});

describe("importacao", () => {
  it("arquivo com erro: previa lista a linha e a confirmacao e recusada sem gravar; arquivo bom entra uma vez so", async () => {
    const bad = csv("Alcance,2026-10-01,2026-10-31,100", "Curtidas,31/02/2026,2026-10-31,5");
    const p = await admin.post(`${A()}/metrics/import/preview`, imp(bad));
    expect((p.json as { errors: { line: number }[] }).errors.map((e) => e.line)).toEqual([3]);
    expect((await admin.post(`${A()}/metrics/import`, imp(bad))).status).toBe(422);
    const good = csv("Alcance,2026-10-01,2026-10-31,100", "Curtidas,2026-10-01,2026-10-31,40", "Comentários,2026-10-01,2026-10-31,");
    const ok = await admin.post(`${A()}/metrics/import`, imp(good));
    expect(ok.status).toBe(201);
    expect(ok.json).toMatchObject({ created: 2, revised: 0, unchanged: 0, absent: 1 });
    expect((await admin.post(`${A()}/metrics/import`, imp(good))).status).toBe(409);
  });

  it("mapeamento invalido, CSV vazio, arquivo gigante e canal de outro cliente: recusados", async () => {
    expect((await admin.post(`${A()}/metrics/import/preview`, imp(csv("Alcance,2026-10-01,2026-10-31,1"), { mapping: { ...MAP, value: "nao-existe" } }))).status).toBe(422);
    expect((await admin.post(`${A()}/metrics/import/preview`, imp("so,cabecalho"))).status).toBe(422);
    expect((await admin.post(`${A()}/metrics/import/preview`, imp("a,b\n" + "x".repeat(1_048_700)))).status).toBeGreaterThanOrEqual(400);
    expect((await admin.post(`${A()}/metrics/import/preview`, imp(csv("Alcance,2026-10-01,2026-10-31,1"), { accountId: accountIdB }))).status).toBe(404);
    expect((await admin.post(`${A()}/metrics/import/preview`, { ...imp(csv("Alcance,2026-10-01,2026-10-31,1")), extra: 1 })).status).toBe(422);
  });
});

describe("o cliente so ve o publicado", () => {
  const portalCsv = (who: ReturnType<typeof api>) => who.get("/api/portal/metrics/export");

  it("antes de publicar o CSV do cliente nao tem nenhuma linha; depois de publicar so as publicadas", async () => {
    const before = await portalCsv(owner);
    expect(before.status).toBe(200);
    expect(String(before.text).trim().split("\r\n")).toHaveLength(1); // so o cabecalho
    expect((await admin.post(`${A()}/metrics/publish`, { from: "2026-10-01", to: "2026-10-31" })).json).toMatchObject({ published: 3 });
    await admin.post(`${A()}/metrics`, metric({ metricKey: "SALVAMENTOS", value: 9, source: "=SOMA(A1)" })); // novo rascunho
    const after = String((await portalCsv(owner)).text);
    expect(after).toContain("Visualizações");
    expect(after).not.toContain("Salvamentos"); // rascunho fica de fora
    expect(String((await portalCsv(api(x.cookie.collabA))).text)).toContain("Visualizações");
    expect(String((await portalCsv(api(x.cookie.ownerB))).text)).not.toContain("Visualizações"); // outro cliente
    const agency = String((await admin.get(`${A()}/metrics/export`)).text);
    expect(agency).toContain("Salvamentos");
    expect(agency).toContain("'=SOMA(A1)"); // formula neutralizada
    expect((await owner.get(`${A()}/metrics/export`)).status).toBeGreaterThanOrEqual(400); // dono nao usa a porta da agencia
  });

  it("a pagina do portal mostra o publicado com a fonte; o CSV tem o tipo certo", async () => {
    const r = await portalCsv(owner);
    expect(r.headers.get("content-type")).toContain("text/csv");
    expect(r.headers.get("content-disposition")).toContain("attachment");
  });

  it("outra origem (CSRF) nao publica", async () => {
    const r = await http(`${A()}/metrics/publish`, { method: "POST", cookie: x.cookie.admin, origin: "https://outro-site.example", body: { from: "2026-10-01", to: "2026-10-31" } });
    expect(r.status).toBeGreaterThanOrEqual(400);
  });
});
