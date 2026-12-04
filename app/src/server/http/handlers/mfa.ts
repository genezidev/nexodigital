import "server-only";
import type { NextRequest } from "next/server";
import QRCode from "qrcode";
import { mfaCodeBody, mfaPasswordBody, mfaPasswordCodeBody } from "@/lib/schemas-mfa";
import { getAuth } from "@/server/auth/instance";
import { getDb } from "@/server/db/client";
import { AppError, ConflictError } from "@/server/errors";
import { requireAdmin, type SessionActor } from "@/server/http/actor";
import { limitRequests, parseBody } from "@/server/http/handler";
import { json } from "@/server/http/respond";
import { alertBackupCodeUsed, assertPassword, claimTotpCode, forgetTrustedDevices, InvalidCodeError, recordMfaEvent, reserveAttempt } from "@/server/services/mfa";

// Spec 0009: o ADMIN ativa, desativa e renova os codigos do PROPRIO segundo fator (a conta vem da sessao).

async function admin(req: NextRequest): Promise<SessionActor> {
  const actor = await requireAdmin(req.headers);
  await limitRequests(req, "mfa", { windowSeconds: 60, max: 20 }, actor.userId);
  return actor;
}

/** Repassa ao navegador os cookies da sessao nova que o Better Auth criou. */
function withCookies(response: Response, from: Response): Response {
  for (const cookie of from.headers.getSetCookie()) response.headers.append("set-cookie", cookie);
  return response;
}

const failed = () => new AppError("MFA_REFUSED", 409, "Nao foi possivel concluir. Atualize a pagina e tente de novo.");

/** Codigo do aplicativo (6 digitos) ou de recuperacao, com a pessoa ja dentro. Lanca quando nao vale. */
async function checkCode(req: NextRequest, userId: string, code: string, allowBackup: boolean): Promise<"totp" | "backup"> {
  const auth = getAuth();
  if (/^\d{6}$/.test(code)) {
    const r = await auth.api.verifyTOTP({ body: { code }, headers: req.headers, asResponse: true });
    if (!r.ok) throw new InvalidCodeError();
    if (!(await claimTotpCode(getDb(), userId, code))) throw new InvalidCodeError("CODE_ALREADY_USED", "Codigo ja usado.");
    return "totp";
  }
  if (!allowBackup) throw new InvalidCodeError();
  const r = await auth.api.verifyBackupCode({ body: { code, disableSession: true }, headers: req.headers, asResponse: true });
  if (!r.ok) throw new InvalidCodeError();
  return "backup";
}

export async function postMfaSetup(req: NextRequest, requestId: string) {
  const actor = await admin(req);
  if (actor.twoFactorEnabled) throw new ConflictError("MFA_ALREADY_ENABLED", "O segundo fator ja esta ativo.");
  const { password } = await parseBody(req, mfaPasswordBody);
  const db = getDb();
  const done = await reserveAttempt(db, actor.userId);
  await assertPassword(db, actor.userId, password);
  await done();
  const r = await getAuth().api.enableTwoFactor({ body: { password }, headers: req.headers, asResponse: true });
  if (!r.ok) throw failed();
  // Os codigos de recuperacao so saem depois do primeiro codigo certo.
  const { totpURI } = (await r.json()) as { totpURI: string };
  const secret = new URL(totpURI).searchParams.get("secret") ?? "";
  return json({ qr: await QRCode.toDataURL(totpURI, { margin: 1, width: 240 }), secret }, 200, requestId);
}

export async function postMfaConfirm(req: NextRequest, requestId: string) {
  const actor = await admin(req);
  if (actor.twoFactorEnabled) throw new ConflictError("MFA_ALREADY_ENABLED", "O segundo fator ja esta ativo.");
  const { code } = await parseBody(req, mfaCodeBody);
  const db = getDb();
  const pending = await db.twoFactor.findUnique({ where: { userId: actor.userId }, select: { verified: true } });
  if (!pending || pending.verified) throw new ConflictError("MFA_NOT_PENDING", "Comece a ativacao de novo.");
  const done = await reserveAttempt(db, actor.userId);
  const others = await db.session.findMany({ where: { userId: actor.userId, token: { not: actor.sessionToken } }, select: { id: true } });
  if (!/^\d{6}$/.test(code)) throw new InvalidCodeError();
  const r = await getAuth().api.verifyTOTP({ body: { code }, headers: req.headers, asResponse: true });
  if (!r.ok) throw new InvalidCodeError();
  await done();
  await claimTotpCode(db, actor.userId, code);
  await db.session.deleteMany({ where: { id: { in: others.map((s) => s.id) } } });
  const { backupCodes } = await getAuth().api.viewBackupCodes({ body: { userId: actor.userId } });
  await recordMfaEvent(db, actor.userId, "mfa.enabled");
  return withCookies(json({ backupCodes }, 200, requestId), r);
}

export async function postMfaDisable(req: NextRequest, requestId: string) {
  const actor = await admin(req);
  if (!actor.twoFactorEnabled) throw new ConflictError("MFA_NOT_ENABLED", "O segundo fator nao esta ativo.");
  const { password, code } = await parseBody(req, mfaPasswordCodeBody);
  const db = getDb();
  const done = await reserveAttempt(db, actor.userId);
  // A senha primeiro: um codigo de recuperacao nao pode ser gasto por quem erra a senha.
  await assertPassword(db, actor.userId, password);
  const used = await checkCode(req, actor.userId, code, true);
  await done();
  if (used === "backup") await alertBackupCodeUsed(db, actor.userId);
  const r = await getAuth().api.disableTwoFactor({ body: { password }, headers: req.headers, asResponse: true });
  if (!r.ok) throw failed();
  await forgetTrustedDevices(db, actor.userId);
  await recordMfaEvent(db, actor.userId, "mfa.disabled");
  return withCookies(json({ ok: true }, 200, requestId), r);
}

export async function postMfaBackupCodes(req: NextRequest, requestId: string) {
  const actor = await admin(req);
  if (!actor.twoFactorEnabled) throw new ConflictError("MFA_NOT_ENABLED", "O segundo fator nao esta ativo.");
  const { password, code } = await parseBody(req, mfaPasswordCodeBody);
  const db = getDb();
  const done = await reserveAttempt(db, actor.userId);
  await assertPassword(db, actor.userId, password);
  await checkCode(req, actor.userId, code, false);
  await done();
  const { backupCodes } = await getAuth().api.generateBackupCodes({ body: { password }, headers: req.headers });
  await recordMfaEvent(db, actor.userId, "mfa.backup_codes_regenerated");
  return json({ backupCodes }, 200, requestId);
}
