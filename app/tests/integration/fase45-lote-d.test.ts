import { verifyPassword } from "better-auth/crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { createAuth } from "@/server/auth/auth";
import { resolveTenantContext, type TenantContext } from "@/server/authorization/context";
import { ConflictError, ForbiddenError, NotFoundError } from "@/server/errors";
import { prepareSupport, recordSupportEvent, sendMemberResetLink, setTemporaryPassword } from "@/server/services/support";
import { addMember, appDb, makeUser, makeWorld, ownerDb, TEST_PASSWORD, type World } from "./helpers/world";

// Fase 4.5, lote D: suporte ao cliente. So ADMIN, so sobre pessoa do cliente; a senha em claro nunca e gravada; qualquer troca
// de senha encerra a exigencia (gatilho do banco); acesso de suporte nao conta como acesso da pessoa.

let w: World;
let admin: TenantContext;
const ctxOf = (userId: string, clientId: string) => resolveTenantContext(appDb, { userId, activeClientId: clientId });
const user = (id: string) => ownerDb.user.findUniqueOrThrow({ where: { id } });
const hashOf = async (userId: string) => (await ownerDb.account.findFirstOrThrow({ where: { userId, providerId: "credential" } })).password!;
const auditOf = (clientId: string) => ownerDb.auditLog.findMany({ where: { clientId }, orderBy: { createdAt: "asc" } });

beforeAll(async () => {
  w = await makeWorld();
  admin = await ctxOf(w.admin.id, w.clientA);
});

describe("senha temporaria", () => {
  it("troca a senha, marca a exigencia por 72 h, derruba as sessoes e nao grava a senha em lugar nenhum", async () => {
    await ownerDb.session.create({ data: { userId: w.ownerA.id, token: `t-${w.ownerA.id}`, expiresAt: new Date(Date.now() + 3600_000) } });
    const now = new Date();
    const out = await setTemporaryPassword(appDb, admin, w.memberOwnerA, now);
    expect(out.password).toMatch(/^[a-z2-9]{4}(-[a-z2-9]{4}){3}$/);
    expect(out.email).toBe(w.ownerA.email);
    const u = await user(w.ownerA.id);
    expect(u.mustChangePassword).toBe(true);
    expect(u.tempPasswordExpiresAt!.getTime()).toBe(now.getTime() + 72 * 3600_000);
    const hash = await hashOf(w.ownerA.id);
    expect(await verifyPassword({ hash, password: out.password })).toBe(true);
    expect(await verifyPassword({ hash, password: TEST_PASSWORD })).toBe(false);
    expect(await ownerDb.session.count({ where: { userId: w.ownerA.id } })).toBe(0);
    const audit = await auditOf(w.clientA);
    expect(audit.at(-1)!.action).toBe("member.temp_password_set");
    expect(JSON.stringify(audit)).not.toContain(out.password);
    expect(JSON.stringify(audit)).not.toContain(hash);
  });

  it("qualquer troca de senha depois, ate pelo papel do app, encerra a exigencia", async () => {
    await appDb.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.system', 'on', true)`;
      await tx.account.updateMany({ where: { userId: w.ownerA.id }, data: { password: "outro-hash" } });
    });
    const u = await user(w.ownerA.id);
    expect([u.mustChangePassword, u.tempPasswordExpiresAt]).toEqual([false, null]);
  });

  it("equipe da agencia e dono do cliente nao podem; membro de outro cliente = nao encontrado", async () => {
    for (const who of [w.staffAssignedA.id, w.ownerA.id, w.collabA.id]) {
      const ctx = await ctxOf(who, w.clientA);
      await expect(setTemporaryPassword(appDb, ctx, w.memberOwnerA)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(prepareSupport(appDb, ctx, w.memberOwnerA)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(sendMemberResetLink(appDb, ctx, w.memberOwnerA, async () => true)).rejects.toBeInstanceOf(ForbiddenError);
    }
    await expect(setTemporaryPassword(appDb, admin, w.memberOwnerB)).rejects.toBeInstanceOf(NotFoundError);
    await expect(prepareSupport(appDb, admin, w.memberOwnerB)).rejects.toBeInstanceOf(NotFoundError);
    expect((await user(w.ownerB.id)).mustChangePassword).toBe(false);
  });

  it("nao vale para a equipe da agencia, conta bloqueada nem acesso revogado", async () => {
    const staffRow = await ownerDb.clientMember.findFirstOrThrow({ where: { clientId: w.clientA, userId: w.staffAssignedA.id } });
    await expect(setTemporaryPassword(appDb, admin, staffRow.id)).rejects.toMatchObject({ code: "SUPPORT_NOT_CLIENT_PERSON" });
    await expect(prepareSupport(appDb, admin, staffRow.id)).rejects.toMatchObject({ code: "SUPPORT_NOT_CLIENT_PERSON" });
    const blocked = await makeUser("USER", "bloq");
    const m = await addMember(w.clientA, blocked.id, "CLIENT_COLLABORATOR");
    await ownerDb.user.update({ where: { id: blocked.id }, data: { banned: true } });
    await expect(setTemporaryPassword(appDb, admin, m.id)).rejects.toBeInstanceOf(ConflictError);
    await ownerDb.user.update({ where: { id: blocked.id }, data: { banned: false } });
    await ownerDb.clientMember.update({ where: { id: m.id }, data: { status: "REVOKED" } });
    await expect(setTemporaryPassword(appDb, admin, m.id)).rejects.toMatchObject({ code: "MEMBER_REVOKED" });
    expect(await verifyPassword({ hash: await hashOf(blocked.id), password: TEST_PASSWORD })).toBe(true);
  });
});

describe("link por e-mail e registro do suporte", () => {
  it("registra se o provedor aceitou ou nao, sem link nem token na auditoria", async () => {
    const seen: string[] = [];
    const auth = createAuth(appDb, { secret: "s".repeat(40), baseURL: "http://127.0.0.1:3000", sendResetPassword: async (d) => void seen.push(d.url) });
    const ok = await sendMemberResetLink(appDb, admin, w.memberOwnerA, async (email) => {
      await auth.api.requestPasswordReset({ body: { email, redirectTo: "/reset-password" } });
      return true;
    });
    expect(ok.delivered).toBe(true);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain("/api/auth/reset-password/");
    const no = await sendMemberResetLink(appDb, admin, w.memberOwnerA, async () => false);
    expect(no.delivered).toBe(false);
    const audit = await auditOf(w.clientA);
    expect(audit.slice(-2).map((a) => a.action)).toEqual(["member.reset_link_sent", "member.reset_link_failed"]);
    expect(JSON.stringify(audit)).not.toContain("reset-password/");
  });

  it("abrir e encerrar o suporte ficam na atividade do cliente, com o administrador como autor", async () => {
    const target = await prepareSupport(appDb, admin, w.memberOwnerA);
    expect(target.userId).toBe(w.ownerA.id);
    await recordSupportEvent(appDb, admin, "support.started", target.userId);
    await recordSupportEvent(appDb, admin, "support.ended", target.userId);
    const rows = (await auditOf(w.clientA)).slice(-2);
    expect(rows.map((r) => [r.action, r.actorId, r.entityId])).toEqual([
      ["support.started", w.admin.id, w.ownerA.id],
      ["support.ended", w.admin.id, w.ownerA.id],
    ]);
  });

  it("cliente suspenso nao abre suporte", async () => {
    await ownerDb.client.update({ where: { id: w.clientA }, data: { status: "SUSPENDED" } });
    await expect(prepareSupport(appDb, admin, w.memberOwnerA)).rejects.toMatchObject({ code: "CLIENT_NOT_ACTIVE" });
    await ownerDb.client.update({ where: { id: w.clientA }, data: { status: "ACTIVE" } });
  });
});
