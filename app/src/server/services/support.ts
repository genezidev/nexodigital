import { randomInt } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { TEMP_PASSWORD_TTL_MS } from "@/server/auth/support-policy";
import type { TenantContext } from "@/server/authorization/context";
import { assertCan } from "@/server/authorization/permissions";
import type { Db } from "@/server/db/client";
import { withTenant, type Scoped } from "@/server/db/scope";
import { ConflictError, ForbiddenError, NotFoundError } from "@/server/errors";
import { recordAudit } from "@/server/repositories/audit";
import { getMemberById } from "@/server/repositories/members";

// Fase 4.5, lote D: suporte ao cliente. So ADMIN, so sobre pessoa DO CLIENTE (nunca ADMIN nem equipe da agencia). A senha atual
// nunca e lida nem mostrada (so existe o hash). Toda acao fica na auditoria do cliente, sem senha, token ou link.

function assertAdminSupport(ctx: TenantContext): void {
  assertCan(ctx, "member:manage");
  if (ctx.globalRole !== "ADMIN") throw new ForbiddenError();
}

/** A pessoa precisa ser deste cliente (senao 404), ter conta de cliente, participacao ativa e conta sem bloqueio. */
async function supportTarget(s: Scoped, memberId: string) {
  const member = await getMemberById(s, memberId);
  if (!member) throw new NotFoundError();
  const user = await s.tx.user.findUnique({ where: { id: member.userId }, select: { id: true, name: true, email: true, role: true, banned: true } });
  if (!user || user.role !== "USER" || member.role === "STAFF") {
    throw new ConflictError("SUPPORT_NOT_CLIENT_PERSON", "O suporte vale so para pessoas do cliente.");
  }
  if (member.status !== "ACTIVE") throw new ConflictError("MEMBER_REVOKED", "Esta pessoa nao tem mais acesso a este cliente.");
  if (user.banned) throw new ConflictError("MEMBER_BLOCKED", "A conta esta bloqueada. Desbloqueie antes.");
  return { memberId: member.id, userId: user.id, name: user.name, email: user.email };
}

const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // sem caracteres que se confundem ao ditar ou copiar a mao

export function generateTempPassword(): string {
  const group = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  return [group(), group(), group(), group()].join("-");
}

/**
 * Cria uma senha temporaria: a antiga deixa de valer, as sessoes caem e, no primeiro acesso, a pessoa so pode criar a dela.
 * A senha em claro e devolvida UMA vez e nunca e gravada.
 */
export async function setTemporaryPassword(db: Db, ctx: TenantContext, memberId: string, now: Date = new Date()) {
  assertAdminSupport(ctx);
  const password = generateTempPassword();
  const hash = await hashPassword(password);
  const expiresAt = new Date(now.getTime() + TEMP_PASSWORD_TTL_MS);
  return withTenant(db, ctx, async (s) => {
    const target = await supportTarget(s, memberId);
    const { count } = await s.tx.account.updateMany({ where: { userId: target.userId, providerId: "credential" }, data: { password: hash } });
    if (count !== 1) throw new ConflictError("NO_PASSWORD_ACCOUNT", "Esta conta nao entra por senha.");
    // Depois da senha: o gatilho do banco zera a exigencia a cada troca, e aqui ela e marcada de novo.
    await s.tx.user.update({ where: { id: target.userId }, data: { mustChangePassword: true, tempPasswordExpiresAt: expiresAt } });
    const revoked = (await s.tx.session.deleteMany({ where: { userId: target.userId } })).count;
    await recordAudit(s, { action: "member.temp_password_set", entityType: "member", entityId: target.memberId, diff: { userId: target.userId, expiresAt, sessionsRevoked: revoked } });
    return { password, expiresAt, email: target.email, name: target.name };
  });
}

/** Envia o link de redefinicao ao e-mail da pessoa. `deliver` diz se o provedor aceitou: nunca ha sucesso falso. */
export async function sendMemberResetLink(db: Db, ctx: TenantContext, memberId: string, deliver: (email: string) => Promise<boolean>) {
  assertAdminSupport(ctx);
  const target = await withTenant(db, ctx, (s) => supportTarget(s, memberId));
  const delivered = await deliver(target.email);
  await withTenant(db, ctx, (s) =>
    recordAudit(s, { action: delivered ? "member.reset_link_sent" : "member.reset_link_failed", entityType: "member", entityId: target.memberId, diff: { userId: target.userId } }),
  );
  return { delivered, email: target.email };
}

/** Confere se pode abrir o suporte: alem das regras da pessoa, o cliente precisa estar ativo (o portal nao abre sem isso). */
export async function prepareSupport(db: Db, ctx: TenantContext, memberId: string) {
  assertAdminSupport(ctx);
  return withTenant(db, ctx, async (s) => {
    const client = await s.tx.client.findUnique({ where: { id: ctx.clientId }, select: { status: true } });
    if (client?.status !== "ACTIVE") throw new ConflictError("CLIENT_NOT_ACTIVE", "O cliente precisa estar ativo.");
    return supportTarget(s, memberId);
  });
}

export async function recordSupportEvent(db: Db, ctx: TenantContext, action: "support.started" | "support.ended", userId: string, diff: Record<string, unknown> = {}) {
  assertAdminSupport(ctx);
  await withTenant(db, ctx, (s) => recordAudit(s, { action, entityType: "user", entityId: userId, diff: { userId, ...diff } }));
}
