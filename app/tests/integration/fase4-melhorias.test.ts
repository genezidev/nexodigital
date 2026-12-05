import { beforeAll, describe, expect, it } from "vitest";
import { resolveTenantContext, type TenantContext } from "@/server/authorization/context";
import { withTenant } from "@/server/db/scope";
import { ConflictError, ForbiddenError } from "@/server/errors";
import { addImprovementEvidence, createImprovement, editImprovement, loadImprovements, setImprovementStatus, setImprovementVisibility } from "@/server/services/improvements";
import { loadMyNotifications } from "@/server/services/notifications";
import { makeStaffAssigned } from "./helpers/phase2";
import { appDb, makeWorld, ownerDb, type World } from "./helpers/world";

// Melhorias (spec 0005, P3) contra o banco real: nada nasce concluido, esperado x observado, so o ADMIN compartilha, o cliente so
// ve concluida E compartilhada (e suas evidencias), texto congelado depois de compartilhada, aviso no sino e isolamento.

let w: World;
let admin: TenantContext;
let staff: TenantContext;
let owner: TenantContext;
let collab: TenantContext;
let adminB: TenantContext;

const ctxOf = (userId: string, clientId: string) => resolveTenantContext(appDb, { userId, activeClientId: clientId });
const base = { category: "BONUS" as const, title: "Reorganização do destaque do perfil", description: "Reordenamos os destaques para o fluxo de contato.", expectedBenefit: "Mais cliques no contato.", occurredOn: "2026-11-20" };
const mk = (ctx: TenantContext = admin, over: Record<string, unknown> = {}) => createImprovement(appDb, ctx, { ...base, ...over } as never);
const seenBy = async (ctx: TenantContext) => (await loadImprovements(appDb, ctx)).map((i) => i.id);

beforeAll(async () => {
  w = await makeWorld();
  const staffUser = await makeStaffAssigned(w.clientA, "staff-melh");
  admin = await ctxOf(w.admin.id, w.clientA);
  adminB = await ctxOf(w.admin.id, w.clientB);
  staff = await ctxOf(staffUser.id, w.clientA);
  owner = await ctxOf(w.ownerA.id, w.clientA);
  collab = await ctxOf(w.collabA.id, w.clientA);
});

describe("criacao e papeis", () => {
  it("nasce interna e planejada; STAFF registra; dono e colaborador nao escrevem; campos obrigatorios", async () => {
    const { id } = await mk(staff);
    const row = (await loadImprovements(appDb, admin)).find((i) => i.id === id)!;
    expect(row).toMatchObject({ status: "PLANEJADA", visibility: "INTERNO", observedBenefit: null, category: "BONUS" });
    await expect(mk(owner)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(mk(collab)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(mk(admin, { title: "  " })).rejects.toMatchObject({ code: "TITLE_REQUIRED" });
    await expect(mk(admin, { description: "" })).rejects.toMatchObject({ code: "DESCRIPTION_REQUIRED" });
    await expect(mk(admin, { occurredOn: "2026-02-31" })).rejects.toMatchObject({ code: "INVALID_DATE" });
  });

  it("o banco recusa melhoria que ja nasce concluida, compartilhada ou com beneficio observado (SQL direto)", async () => {
    for (const cols of [`status = 'CONCLUIDA'`, `visibility = 'COMPARTILHADO'`]) {
      const status = cols.includes("status") ? "CONCLUIDA" : "PLANEJADA";
      const visibility = cols.includes("visibility") ? "COMPARTILHADO" : "INTERNO";
      await expect(
        ownerDb.$executeRawUnsafe(`INSERT INTO improvements (client_id, category, title, description, occurred_on, status, visibility, completed_at, created_by_id, updated_by_id) VALUES ('${w.clientA}', 'BONUS', 't', 'd', '2026-11-20', '${status}', '${visibility}', ${status === "CONCLUIDA" ? "now()" : "NULL"}, '${w.admin.id}', '${w.admin.id}')`),
      ).rejects.toThrow();
    }
    await expect(ownerDb.$executeRawUnsafe(`INSERT INTO improvements (client_id, category, title, description, occurred_on, observed_benefit, created_by_id, updated_by_id) VALUES ('${w.clientA}', 'BONUS', 't', 'd', '2026-11-20', 'ganhou', '${w.admin.id}', '${w.admin.id}')`)).rejects.toThrow();
  });
});

describe("visibilidade para o cliente", () => {
  let id: string;

  it("interna, em andamento ou concluida-mas-interna: o cliente nao ve nada", async () => {
    id = (await mk(admin)).id;
    expect(await seenBy(owner)).not.toContain(id);
    await setImprovementStatus(appDb, staff, id, { to: "EM_ANDAMENTO" });
    expect(await seenBy(owner)).not.toContain(id);
    await addImprovementEvidence(appDb, staff, id, { url: "https://exemplo.com.br/print-1", label: "Print do destaque" });
    await setImprovementStatus(appDb, staff, id, { to: "CONCLUIDA", observedBenefit: "Cliques no contato subiram no período." });
    expect(await seenBy(owner)).not.toContain(id); // concluida, mas ainda interna
    expect(await seenBy(admin)).toContain(id);
  });

  it("so o ADMIN compartilha; ao compartilhar a concluida o dono e o colaborador veem, com evidencia, e recebem aviso no sino", async () => {
    await expect(setImprovementVisibility(appDb, staff, id, "COMPARTILHADO")).rejects.toBeInstanceOf(ForbiddenError);
    await setImprovementVisibility(appDb, admin, id, "COMPARTILHADO");
    for (const who of [owner, collab]) {
      const seen = (await loadImprovements(appDb, who)).find((i) => i.id === id)!;
      expect(seen).toMatchObject({ status: "CONCLUIDA", visibility: "COMPARTILHADO", expectedBenefit: "Mais cliques no contato.", observedBenefit: "Cliques no contato subiram no período." });
      expect(seen.evidence.map((e) => e.url)).toEqual(["https://exemplo.com.br/print-1"]);
    }
    const types = async (userId: string) => (await loadMyNotifications(appDb, userId, 50)).items.map((n) => n.type);
    expect(await types(w.ownerA.id)).toContain("IMPROVEMENT_SHARED");
    expect(await types(w.collabA.id)).toContain("IMPROVEMENT_SHARED");
    expect(await types(w.admin.id)).not.toContain("IMPROVEMENT_SHARED");
    expect(await seenBy(await ctxOf(w.ownerB.id, w.clientB))).not.toContain(id); // outro cliente
  });

  it("compartilhada aparece antes de concluir; cancelada some, e a evidencia dela nao vaza por SQL direto", async () => {
    const other = (await mk(admin, { title: "Em andamento compartilhada" })).id;
    await setImprovementStatus(appDb, admin, other, { to: "EM_ANDAMENTO" });
    await addImprovementEvidence(appDb, admin, other, { url: "https://exemplo.com.br/escondida" });
    await setImprovementVisibility(appDb, admin, other, "COMPARTILHADO");
    expect(await seenBy(owner)).toContain(other);
    await setImprovementStatus(appDb, admin, other, { to: "CANCELADA" });
    expect(await seenBy(owner)).not.toContain(other);
    const ev = await withTenant(appDb, owner, (s) => s.tx.improvementEvidence.findMany({ where: { improvementId: other } }));
    expect(ev).toHaveLength(0);
  });
});

describe("esperado x observado e congelamento", () => {
  it("observado so ao concluir; concluida e compartilhada nao se edita nem muda de status; deixar de compartilhar permite corrigir", async () => {
    const id = (await mk(admin)).id;
    await expect(setImprovementStatus(appDb, admin, id, { to: "EM_ANDAMENTO", observedBenefit: "já ganhou" })).rejects.toMatchObject({ code: "OBSERVED_ONLY_WHEN_DONE" });
    await expect(editImprovement(appDb, admin, id, { title: "t", description: "d", observedBenefit: "x", occurredOn: "2026-11-20" })).rejects.toMatchObject({ code: "OBSERVED_ONLY_WHEN_DONE" });
    await setImprovementStatus(appDb, admin, id, { to: "CONCLUIDA", observedBenefit: "Resultado visto." });
    await setImprovementVisibility(appDb, admin, id, "COMPARTILHADO");
    await expect(editImprovement(appDb, admin, id, { title: "novo", description: "d", occurredOn: "2026-11-20" })).rejects.toBeInstanceOf(ConflictError);
    await expect(ownerDb.improvement.update({ where: { id }, data: { title: "mudou por baixo" } })).rejects.toThrow(); // gatilho, ate para o dono do banco
    await expect(setImprovementStatus(appDb, admin, id, { to: "PLANEJADA" })).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
    await setImprovementVisibility(appDb, admin, id, "INTERNO");
    await editImprovement(appDb, admin, id, { title: "Corrigido", description: "d", observedBenefit: "Resultado corrigido.", occurredOn: "2026-11-20" });
    expect((await loadImprovements(appDb, admin)).find((i) => i.id === id)).toMatchObject({ title: "Corrigido", observedBenefit: "Resultado corrigido." });
  });

  it("transicoes: concluida e final; cancelada so volta a planejada; evidencia: so https, sem repetir, e nao em cancelada", async () => {
    const id = (await mk(admin)).id;
    await setImprovementStatus(appDb, admin, id, { to: "CANCELADA" });
    await expect(setImprovementStatus(appDb, admin, id, { to: "CONCLUIDA" })).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
    await expect(addImprovementEvidence(appDb, admin, id, { url: "https://exemplo.com.br/x" })).rejects.toMatchObject({ code: "CANCELLED" });
    await expect(setImprovementVisibility(appDb, admin, id, "COMPARTILHADO")).rejects.toMatchObject({ code: "CANCELLED" });
    await setImprovementStatus(appDb, admin, id, { to: "PLANEJADA" });
    await expect(addImprovementEvidence(appDb, admin, id, { url: "http://golpe.example" })).rejects.toMatchObject({ code: "INVALID_LINK" });
    await addImprovementEvidence(appDb, admin, id, { url: "https://exemplo.com.br/x" });
    await expect(addImprovementEvidence(appDb, admin, id, { url: "https://exemplo.com.br/x" })).rejects.toBeInstanceOf(ConflictError);
    await expect(setImprovementStatus(appDb, owner, id, { to: "CONCLUIDA" })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("isolamento e dono do banco", () => {
  it("melhoria de outro cliente nao e alcancada por id (404) e o app nao apaga nada", async () => {
    const idB = (await mk(adminB)).id;
    await expect(setImprovementStatus(appDb, admin, idB, { to: "EM_ANDAMENTO" })).rejects.toMatchObject({ status: 404 });
    await expect(addImprovementEvidence(appDb, admin, idB, { url: "https://exemplo.com.br/y" })).rejects.toMatchObject({ status: 404 });
    await expect(withTenant(appDb, admin, (s) => s.tx.$executeRaw`DELETE FROM improvements WHERE client_id = ${w.clientA}::uuid`)).rejects.toThrow();
    await expect(withTenant(appDb, admin, (s) => s.tx.$executeRaw`DELETE FROM improvement_evidence WHERE client_id = ${w.clientA}::uuid`)).rejects.toThrow();
  });

  it("concluida e FINAL no banco: nem por SQL direto (status e data de conclusao juntos) ela volta a planejada", async () => {
    const id = (await mk(admin)).id;
    await setImprovementStatus(appDb, admin, id, { to: "CONCLUIDA" });
    await expect(ownerDb.improvement.update({ where: { id }, data: { status: "PLANEJADA", completedAt: null } })).rejects.toThrow();
    await expect(ownerDb.improvement.update({ where: { id }, data: { status: "EM_ANDAMENTO", completedAt: null } })).rejects.toThrow();
    await expect(ownerDb.improvement.update({ where: { id }, data: { category: "CONTRATADO" } })).rejects.toThrow(); // categoria nao muda
  });

  it("STAFF nao compartilha nem por SQL direto (gatilho exige ADMIN)", async () => {
    const id = (await mk(admin)).id;
    await expect(withTenant(appDb, staff, (s) => s.tx.improvement.update({ where: { id }, data: { visibility: "COMPARTILHADO" } }))).rejects.toThrow();
  });
});
