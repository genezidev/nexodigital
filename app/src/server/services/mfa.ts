import { createHash } from "node:crypto";
import { verifyPassword } from "better-auth/crypto";
import { MFA_APP_ATTEMPTS, MFA_USED_CODE_SECONDS } from "@/server/auth/mfa-policy";
import { systemContextForAdmin } from "@/server/authorization/context";
import type { Db } from "@/server/db/client";
import { withSystem } from "@/server/db/scope";
import { AppError, TooManyRequestsError } from "@/server/errors";
import { consumeRateLimit, refundRateLimit } from "@/server/http/rate-limit";
import { recordSystemAudit } from "@/server/repositories/audit";
import { insertNotifications } from "@/server/repositories/notifications";

// Spec 0009: regras do segundo fator que sao do app (o resto e do plugin do Better Auth): codigo nao se repete, limite de
// erros nas rotas do app, auditoria e aviso de seguranca. So ADMIN.

export class InvalidPasswordError extends AppError {
  constructor() {
    super("INVALID_PASSWORD", 422, "A senha esta incorreta.");
  }
}

export class InvalidCodeError extends AppError {
  constructor(code = "INVALID_CODE", message = "Codigo incorreto.") {
    super(code, 422, message);
  }
}

/** Reserva o codigo para esta conta: falso quando ele ja foi aceito ha pouco (o plugin nao recusa repeticao). */
export async function claimTotpCode(db: Db, userId: string, code: string): Promise<boolean> {
  const key = `app:mfa-used:${userId}:${createHash("sha256").update(code).digest("hex")}`;
  return (await consumeRateLimit(db, key, MFA_USED_CODE_SECONDS, 1)).allowed;
}

const attemptsKey = (userId: string) => `app:mfa-try:${userId}`;

/** Reserva uma tentativa antes de conferir senha ou codigo; quem acerta devolve a vaga. */
export async function reserveAttempt(db: Db, userId: string): Promise<() => Promise<void>> {
  const r = await consumeRateLimit(db, attemptsKey(userId), MFA_APP_ATTEMPTS.windowSeconds, MFA_APP_ATTEMPTS.max);
  if (!r.allowed) throw new TooManyRequestsError(r.retryAfterSeconds);
  return () => refundRateLimit(db, attemptsKey(userId));
}

export async function assertPassword(db: Db, userId: string, password: string): Promise<void> {
  const account = await db.account.findFirst({ where: { userId, providerId: "credential" }, select: { password: true } });
  if (!account?.password || !(await verifyPassword({ hash: account.password, password }))) throw new InvalidPasswordError();
}

export type MfaEvent = "mfa.enabled" | "mfa.disabled" | "mfa.backup_codes_regenerated" | "mfa.backup_code_used";

/** Auditoria da propria conta (sem cliente). Nunca leva segredo nem codigo. Confere no banco que e ADMIN. */
export async function recordMfaEvent(db: Db, userId: string, action: MfaEvent): Promise<void> {
  const sys = await systemContextForAdmin(db, userId);
  await withSystem(db, sys, (tx) => recordSystemAudit({ tx, sys }, { action, entityType: "user", entityId: userId }));
}

/** Aviso no sino de todo ADMIN: um codigo de recuperacao foi usado. */
export async function alertBackupCodeUsed(db: Db, userId: string): Promise<void> {
  await recordMfaEvent(db, userId, "mfa.backup_code_used");
  const sys = await systemContextForAdmin(db, userId);
  await withSystem(db, sys, async (tx) => {
    const who = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true } });
    const admins = await tx.user.findMany({ where: { role: "ADMIN", banned: false }, select: { id: true } });
    await insertNotifications(
      tx,
      admins.map((a) => ({
        userId: a.id,
        clientId: null,
        clientName: "Segurança",
        type: "SECURITY_ALERT",
        title: "Código de recuperação usado",
        detail: `Conta de ${who.name}`.slice(0, 200),
        href: "/admin/settings",
        entityType: null,
        entityId: null,
      })),
    );
  });
}

/** Aparelhos confiaveis e pedidos de codigo em aberto desta conta (guardados em verifications com value = id). */
export async function forgetTrustedDevices(db: Db, userId: string): Promise<void> {
  await db.verification.deleteMany({ where: { value: userId } });
}
