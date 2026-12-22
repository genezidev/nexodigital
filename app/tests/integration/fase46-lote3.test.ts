import { beforeAll, describe, expect, it } from "vitest";
import { resolveTenantContext, type TenantContext } from "@/server/authorization/context";
import { ForbiddenError } from "@/server/errors";
import { editMaterial, sendVersion, updatePlanning } from "@/server/services/contents";
import { createMeeting, editMeeting, loadMeetings, setMeetingStatus, setMeetingVisibility } from "@/server/services/meetings";
import { createAccount, loadMetrics, recordMetric } from "@/server/services/metrics";
import { makePhase2, makeStaffAssigned, type Phase2Data } from "./helpers/phase2";
import { appDb, makeWorld, ownerDb, type World } from "./helpers/world";

// Spec 0011, lote 3, contra o banco real: formulario mais curto nao apaga o que ja existe; "atualizar numero" com publicacao
// de um so; links de materiais na reuniao com o congelamento e o isolamento de sempre.

let w: World;
let data: Phase2Data;
let admin: TenantContext;
let staff: TenantContext;
let owner: TenantContext;

const ctxOf = (userId: string, clientId: string) => resolveTenantContext(appDb, { userId, activeClientId: clientId });

beforeAll(async () => {
  w = await makeWorld();
  data = await makePhase2(w.clientA, w.admin.id, w.ownerA.id);
  const staffUser = await makeStaffAssigned(w.clientA, "staff-lote3");
  admin = await ctxOf(w.admin.id, w.clientA);
  staff = await ctxOf(staffUser.id, w.clientA);
  owner = await ctxOf(w.ownerA.id, w.clientA);
});

describe("conteudo: campos que sairam da tela continuam gravados", () => {
  it("salvar so o titulo nao apaga pilar, objetivo nem notas internas", async () => {
    await updatePlanning(appDb, admin, data.contentShared, { title: "Titulo novo" });
    const c = await ownerDb.content.findUniqueOrThrow({ where: { id: data.contentShared } });
    expect(c).toMatchObject({ title: "Titulo novo", objective: data.marks.objective, internalNotes: data.marks.internalNote });
    expect(c.pillar).not.toBeNull();
  });

  it("salvar so a legenda mantem CTA, hashtags e briefing no rascunho e na versao nova depois do envio", async () => {
    const kept = { cta: "Chamada guardada", hashtags: ["guardada"], briefing: data.marks.briefing };
    await editMaterial(appDb, admin, data.contentInternal, kept);
    const draft = await editMaterial(appDb, admin, data.contentInternal, { caption: "so a legenda" });
    expect(await ownerDb.contentVersion.findUniqueOrThrow({ where: { id: draft.versionId } })).toMatchObject({ caption: "so a legenda", ...kept });
    await sendVersion(appDb, admin, data.contentInternal);
    const next = await editMaterial(appDb, admin, data.contentInternal, { caption: "outra legenda" });
    expect(next.versionId).not.toBe(draft.versionId);
    expect(await ownerDb.contentVersion.findUniqueOrThrow({ where: { id: next.versionId } })).toMatchObject({ caption: "outra legenda", ...kept });
  });
});

describe("indicadores: atualizar guardando o historico", () => {
  const OCT = { periodStart: "2026-10-01", periodEnd: "2026-10-31" };
  const SEP = { periodStart: "2026-09-01", periodEnd: "2026-09-30" };
  let account: string;
  const rec = (ctx: TenantContext, over: Record<string, unknown>) =>
    recordMetric(appDb, ctx, { accountId: account, metricKey: "VISUALIZACOES", origin: "TOTAL", source: "Insights", ...OCT, ...over } as never);
  const current = async (ctx: TenantContext, start = OCT.periodStart) => (await loadMetrics(appDb, ctx)).rows.find((r) => r.periodStart === start);

  beforeAll(async () => {
    account = (await createAccount(appDb, admin, { network: "INSTAGRAM", handle: "@lote3" })).id;
  });

  it("publica so o numero atualizado; o rascunho de outro periodo continua rascunho", async () => {
    await rec(staff, { ...SEP, value: 500 });
    await rec(staff, { value: 1000 });
    await rec(admin, { value: 1200, publish: true });
    expect(await current(owner)).toMatchObject({ value: 1200, published: true });
    expect(await current(owner, SEP.periodStart)).toBeUndefined();
    expect(await current(admin, SEP.periodStart)).toMatchObject({ published: false });
  });

  it("o historico vai para a agencia e nao para o cliente", async () => {
    expect((await current(admin))?.history).toEqual([expect.objectContaining({ revision: 1, value: 1000, published: false })]);
    expect((await current(owner))?.history).toBeUndefined();
  });

  it("a equipe atualiza mas nao publica, e nada e gravado quando tenta", async () => {
    await expect(rec(staff, { value: 9999, publish: true })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await current(admin))?.value).toBe(1200);
  });

  it("valor igual com publicar marcado publica o rascunho que ja existia", async () => {
    await rec(admin, { ...SEP, value: 500, publish: true });
    expect(await current(owner, SEP.periodStart)).toMatchObject({ value: 500 });
  });
});

describe("reuniao: links de materiais", () => {
  const base = { title: "Com materiais", date: "2026-11-10", time: "14:30", timezone: "America/Maceio" };
  const DOC = "https://docs.exemplo.com.br/pauta";
  const PDF = "https://drive.exemplo.com.br/resumo.pdf?x=1&y=2";

  it("grava sem repetir, mostra ao cliente so depois de compartilhar e congela com a reuniao realizada", async () => {
    const { id } = await createMeeting(appDb, staff, { ...base, materialLinks: [DOC, PDF, DOC] });
    const find = async (ctx: TenantContext) => (await loadMeetings(appDb, ctx)).find((m) => m.id === id);
    expect((await find(admin))?.materialLinks).toEqual([DOC, PDF]);
    expect(await find(owner)).toBeUndefined();
    await setMeetingVisibility(appDb, admin, id, "COMPARTILHADO");
    expect((await find(owner))?.materialLinks).toEqual([DOC, PDF]);
    await setMeetingStatus(appDb, admin, id, { to: "REALIZADA" }, new Date("2026-12-01T00:00:00Z"));
    await expect(editMeeting(appDb, admin, id, { ...base, materialLinks: [] })).rejects.toMatchObject({ code: "FROZEN" });
    await expect(ownerDb.$executeRaw`UPDATE meetings SET material_links = '{}' WHERE id = ${id}::uuid`).rejects.toThrow();
  });

  it("recusa link sem https, mais de 10, e o banco recusa o que o servico nao deixaria passar", async () => {
    await expect(createMeeting(appDb, admin, { ...base, materialLinks: ["http://inseguro.example"] })).rejects.toMatchObject({ code: "INVALID_LINK" });
    await expect(createMeeting(appDb, admin, { ...base, materialLinks: Array.from({ length: 11 }, (_, i) => `${DOC}/${i}`) })).rejects.toMatchObject({ code: "TOO_MANY" });
    const { id } = await createMeeting(appDb, admin, base);
    for (const bad of [["javascript:alert(1)"], ["https://a.example\nhttp://b.example"], [""]]) {
      await expect(ownerDb.$executeRaw`UPDATE meetings SET material_links = ${bad}::text[] WHERE id = ${id}::uuid`).rejects.toThrow();
    }
  });
});
