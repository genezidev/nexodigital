import "server-only";
import type { NextRequest } from "next/server";
import { createAuth } from "@/server/auth/auth";
import { getAuth } from "@/server/auth/instance";
import { systemContextForSession } from "@/server/authorization/context";
import { isEmailDeliveryAvailable } from "@/server/config/email";
import { getServerEnv } from "@/server/config/env";
import { getDb } from "@/server/db/client";
import { withSystem } from "@/server/db/scope";
import { sendEmail } from "@/server/email/mailer";
import { resetPasswordEmail } from "@/server/email/templates";
import { AppError, ConflictError } from "@/server/errors";
import { requireActor, requireAdmin } from "@/server/http/actor";
import { adminCtx, uuid } from "@/server/http/api";
import { limitRequests } from "@/server/http/handler";
import { json } from "@/server/http/respond";
import { resolveAdminClientContext } from "@/server/services/access";
import { prepareSupport, recordSupportEvent, sendMemberResetLink, setTemporaryPassword } from "@/server/services/support";

// Fase 4.5, lote D. Todas as rotas de entrada exigem ADMIN; a de saida exige uma sessao de suporte aberta.

export async function postTempPassword(req: NextRequest, clientId: string, memberId: string, requestId: string) {
  await requireAdmin(req.headers);
  const a = await adminCtx(req, clientId);
  const result = await setTemporaryPassword(getDb(), a.ctx, uuid(memberId));
  return json({ ...result, loginUrl: new URL("/login", getServerEnv().APP_URL).toString() }, 200, requestId);
}

/** Pede o link ao proprio Better Auth e observa se o provedor de e-mail aceitou (a instancia comum engole a falha de proposito). */
async function deliverResetLink(email: string): Promise<boolean> {
  const env = getServerEnv();
  let delivered = false;
  const auth = createAuth(getDb(), {
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.APP_URL,
    sendResetPassword: async (data) => {
      try {
        await sendEmail({ to: data.email, ...resetPasswordEmail({ url: data.url }) });
        delivered = true;
      } catch (error) {
        console.error("[email] link de suporte nao enviado:", error instanceof Error ? error.name : "erro");
      }
    },
  });
  await auth.api.requestPasswordReset({ body: { email, redirectTo: "/reset-password" } });
  return delivered;
}

export async function postResetLink(req: NextRequest, clientId: string, memberId: string, requestId: string) {
  await requireAdmin(req.headers);
  const a = await adminCtx(req, clientId);
  if (!isEmailDeliveryAvailable()) throw new AppError("EMAIL_UNAVAILABLE", 503, "O envio de e-mail nao esta configurado.");
  const id = uuid(memberId);
  await limitRequests(req, "support-reset", { windowSeconds: 600, max: 10 }, id);
  const result = await sendMemberResetLink(getDb(), a.ctx, id, deliverResetLink);
  if (!result.delivered) throw new AppError("EMAIL_NOT_SENT", 502, "O provedor de e-mail nao aceitou o envio.");
  return json({ ok: true, email: result.email }, 200, requestId);
}

/** Repassa ao navegador so os cookies que o Better Auth definiu (sessao de suporte e a volta do administrador). */
function withCookies(response: Response, from: Response): Response {
  for (const cookie of from.headers.getSetCookie()) response.headers.append("set-cookie", cookie);
  return response;
}

export async function postSupportStart(req: NextRequest, clientId: string, memberId: string, requestId: string) {
  await requireAdmin(req.headers);
  const a = await adminCtx(req, clientId);
  const db = getDb();
  const target = await prepareSupport(db, a.ctx, uuid(memberId));
  const opened = await getAuth().api.impersonateUser({ body: { userId: target.userId }, headers: req.headers, asResponse: true });
  if (!opened.ok) throw new ConflictError("SUPPORT_REFUSED", "Nao foi possivel abrir o acesso de suporte.");
  const { session } = (await opened.json()) as { session: { token: string; expiresAt: string } };
  // A sessao de suporte fica presa ao cliente de onde o administrador veio (a pessoa pode ter mais de um).
  await withSystem(db, systemContextForSession(target.userId), (tx) =>
    tx.session.updateMany({ where: { token: session.token, userId: target.userId }, data: { activeClientId: a.ctx.clientId } }),
  );
  await recordSupportEvent(db, a.ctx, "support.started", target.userId, { expiresAt: session.expiresAt });
  return withCookies(json({ ok: true }, 200, requestId), opened);
}

export async function postSupportStop(req: NextRequest, requestId: string) {
  const actor = await requireActor(req.headers);
  if (!actor.support) throw new ConflictError("NOT_IN_SUPPORT", "Nao ha acesso de suporte aberto.");
  const db = getDb();
  const admin = { userId: actor.support.adminId, role: "ADMIN" as const, name: actor.support.adminName, email: actor.support.adminEmail };
  if (actor.activeClientId) {
    const ctx = await resolveAdminClientContext(db, admin, actor.activeClientId);
    await recordSupportEvent(db, ctx, "support.ended", actor.userId);
  }
  const back = await getAuth().api.stopImpersonating({ headers: req.headers, asResponse: true });
  if (back.ok) return withCookies(json({ ok: true, returnTo: actor.activeClientId ? `/admin/clients/${actor.activeClientId}` : "/admin" }, 200, requestId), back);
  // A sessao do administrador nao existe mais (saiu em outro lugar): encerra o suporte e pede login.
  const out = await getAuth().api.signOut({ headers: req.headers, asResponse: true });
  return withCookies(json({ ok: true, returnTo: "/login" }, 200, requestId), out);
}
