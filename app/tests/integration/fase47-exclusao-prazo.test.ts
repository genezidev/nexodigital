import { beforeAll, describe, expect, it } from "vitest";
import { resolveTenantContext, type TenantContext } from "@/server/authorization/context";
import { ForbiddenError, NotFoundError } from "@/server/errors";
import { registerPublishedPost } from "@/server/services/contents";
import { approveByDeadline, loadOverdueApprovals } from "@/server/services/deadline-approval";
import { purgeItem } from "@/server/services/purge";
import { pagePublishedPostsFor } from "@/server/services/queries";
import { makePhase2, makeStaffAssigned, type Phase2Data } from "./helpers/phase2";
import { appDb, makeWorld, ownerDb, type World } from "./helpers/world";

// Spec 0012, entregas B e C, contra o banco real: excluir peca e roteiro, aprovar por prazo e filtrar Meus posts.

let w: World;
let data: Phase2Data;
let admin: TenantContext;
let staff: TenantContext;
let owner: TenantContext;

const ctxOf = (userId: string) => resolveTenantContext(appDb, { userId, activeClientId: w.clientA });
const actor = () => ({ userId: w.admin.id, role: "ADMIN" as const, name: "Admin", email: "admin@x.test" });
const content = (id: string) => ownerDb.content.findUnique({ where: { id } });
/** Data do envio fica no passado porque o relogio da aprovacao e o de "agora + N dias". */
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000);

beforeAll(async () => {
  w = await makeWorld();
  data = await makePhase2(w.clientA, w.admin.id, w.ownerA.id);
  const staffUser = await makeStaffAssigned(w.clientA, "staff-fase47");
  admin = await ctxOf(w.admin.id);
  staff = await ctxOf(staffUser.id);
  owner = await ctxOf(w.ownerA.id);
});

describe("aprovacao por falta de resposta", () => {
  it("antes do prazo recusa; depois, so o administrador, sem linha em approvals", async () => {
    await expect(approveByDeadline(appDb, admin, data.contentShared)).rejects.toMatchObject({ code: "DEADLINE_NOT_PASSED" });
    const later = inDays(10);
    expect((await loadOverdueApprovals(appDb, admin, later)).has(data.contentShared)).toBe(true);
    expect((await loadOverdueApprovals(appDb, staff, later)).size).toBe(0);
    await expect(approveByDeadline(appDb, staff, data.contentShared, later)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(approveByDeadline(appDb, owner, data.contentShared, later)).rejects.toBeInstanceOf(ForbiddenError);
    await approveByDeadline(appDb, admin, data.contentShared, later);
    const c = await content(data.contentShared);
    expect(c?.status).toBe("APROVADO");
    expect(c?.approvedByDeadlineAt).not.toBeNull();
    expect(await ownerDb.approval.count({ where: { contentId: data.contentShared } })).toBe(0);
    expect(await ownerDb.auditLog.count({ where: { action: "content.approved_by_deadline", entityId: data.contentShared } })).toBe(1);
  });
});

describe("meus posts: bonus e pacote", () => {
  it("post registrado e bonus; os filtros separam", async () => {
    const { id } = await registerPublishedPost(appDb, admin, { cycleId: data.cycleId, title: "Bonus ficticio", publicationUrl: "https://www.instagram.com/p/fase47bonus/", publishedOn: "2026-11-05", format: "ARTE", channel: "INSTAGRAM" });
    const list = async (kind?: "bonus" | "pacote") => (await pagePublishedPostsFor(appDb, owner, { page: 1, pageSize: 50, kind })).items.map((i) => i.id);
    expect(await list("bonus")).toContain(id);
    expect(await list("pacote")).not.toContain(id);
    expect((await pagePublishedPostsFor(appDb, owner, { page: 1, pageSize: 50, q: "bonus ficticio", format: "ARTE", cycleId: data.cycleId })).total).toBe(1);
  });
});

describe("excluir peca e roteiro", () => {
  it("so o administrador; a peca sai com versoes, decisoes e comentarios, e deixa copia", async () => {
    await expect(purgeItem(appDb, { userId: staff.userId, role: "STAFF", name: "Staff", email: "staff@x.test" }, staff, "content", data.contentShared, "")).rejects.toBeInstanceOf(ForbiddenError);
    await purgeItem(appDb, actor(), admin, "content", data.contentShared, "");
    expect(await content(data.contentShared)).toBeNull();
    expect(await ownerDb.contentVersion.count({ where: { contentId: data.contentShared } })).toBe(0);
    expect(await ownerDb.comment.count({ where: { contentId: data.contentShared } })).toBe(0);
    const [copy] = await ownerDb.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM purge_snapshots WHERE entity_id = ${data.contentShared}::uuid`;
    expect(Number(copy.n)).toBe(1);
  });

  it("roteiro sai com cenas e gravacoes; de outro cliente e inexistente", async () => {
    const other = await resolveTenantContext(appDb, { userId: w.admin.id, activeClientId: w.clientB });
    await expect(purgeItem(appDb, actor(), other, "script", data.scriptSent, "")).rejects.toBeInstanceOf(NotFoundError);
    await purgeItem(appDb, actor(), admin, "script", data.scriptSent, "");
    expect(await ownerDb.script.findUnique({ where: { id: data.scriptSent } })).toBeNull();
    expect(await ownerDb.scriptScene.count({ where: { scriptId: data.scriptSent } })).toBe(0);
    expect(await ownerDb.recording.count({ where: { scriptId: data.scriptSent } })).toBe(0);
  });
});
