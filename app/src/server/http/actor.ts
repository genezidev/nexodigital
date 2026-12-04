import "server-only";
import type { GlobalRole } from "@/generated/prisma/enums";
import { getAuth } from "@/server/auth/instance";
import { SUPPORT_SESSION_SECONDS } from "@/server/auth/support-policy";
import { systemContextForSession } from "@/server/authorization/context";
import { getDb } from "@/server/db/client";
import { withSystem } from "@/server/db/scope";
import { ForbiddenError, PasswordChangeRequiredError, UnauthorizedError } from "@/server/errors";
import { assertAdmin, assertStaffArea, type Actor } from "@/server/services/access";

export interface SessionActor extends Actor {
  sessionToken: string;
  /** Cliente ativo gravado PELO SERVIDOR na sessao. So vira contexto apos resolveTenantContext. */
  activeClientId: string | null;
  themePreference: "SYSTEM" | "LIGHT" | "DARK";
  /** Segundo fator ativo nesta conta (spec 0009). */
  twoFactorEnabled: boolean;
  /** Senha temporaria: ate criar a propria, a pessoa nao acessa nada. Sempre falso no modo suporte (que so le). */
  mustChangePassword: boolean;
  tempPasswordExpired: boolean;
  /** Preenchido quando um ADMIN esta vendo o portal como esta pessoa. */
  support: { adminId: string; adminName: string; adminEmail: string; expiresAt: Date } | null;
}

/** Quem abriu o suporte precisa continuar sendo ADMIN ativo, e o acesso tem prazo fixo a partir da abertura. */
async function resolveSupport(adminId: string, openedAt: Date): Promise<SessionActor["support"]> {
  const expiresAt = new Date(openedAt.getTime() + SUPPORT_SESSION_SECONDS * 1000);
  if (expiresAt.getTime() <= Date.now()) return null;
  const admin = await withSystem(getDb(), systemContextForSession(adminId), (tx) =>
    tx.user.findUnique({ where: { id: adminId }, select: { name: true, email: true, role: true, banned: true, banExpires: true } }),
  );
  if (!admin || admin.role !== "ADMIN") return null;
  if (admin.banned && (!admin.banExpires || admin.banExpires.getTime() > Date.now())) return null;
  return { adminId, adminName: admin.name, adminEmail: admin.email, expiresAt };
}

/**
 * Le a sessao no banco (sem cookie cache): sessao revogada, expirada ou conta bloqueada = null
 * na requisicao seguinte. O papel vem do banco, nunca do navegador.
 */
export async function getActor(headers: Headers): Promise<SessionActor | null> {
  const result = await getAuth().api.getSession({ headers });
  if (!result) return null;
  const user = result.user as typeof result.user & {
    role?: string | null;
    banned?: boolean | null;
    banExpires?: Date | null;
    themePreference?: string | null;
    twoFactorEnabled?: boolean | null;
  };
  const session = result.session as typeof result.session & { activeClientId?: string | null; impersonatedBy?: string | null };
  if (user.banned && (!user.banExpires || new Date(user.banExpires).getTime() > Date.now())) return null;
  const role = (user.role ?? "USER") as GlobalRole;
  if (role !== "ADMIN" && role !== "STAFF" && role !== "USER") return null;
  let support: SessionActor["support"] = null;
  if (session.impersonatedBy) {
    // Suporte so sobre pessoa de cliente; qualquer duvida sobre quem abriu derruba o acesso.
    support = role === "USER" ? await resolveSupport(session.impersonatedBy, new Date(session.createdAt)) : null;
    if (!support) return null;
  }
  // Lido direto do banco: a exigencia de troca nao faz parte do que o Better Auth devolve ao navegador.
  const flags =
    role === "USER" && !support
      ? await withSystem(getDb(), systemContextForSession(user.id), (tx) =>
          tx.user.findUnique({ where: { id: user.id }, select: { mustChangePassword: true, tempPasswordExpiresAt: true } }),
        )
      : null;
  const mustChangePassword = flags?.mustChangePassword === true;
  const expires = flags?.tempPasswordExpiresAt?.getTime() ?? 0;
  const theme = user.themePreference === "LIGHT" || user.themePreference === "DARK" ? user.themePreference : "SYSTEM";
  return {
    userId: user.id,
    role,
    name: user.name,
    email: user.email,
    sessionToken: session.token,
    activeClientId: session.activeClientId ?? null,
    themePreference: theme,
    twoFactorEnabled: user.twoFactorEnabled === true,
    mustChangePassword,
    tempPasswordExpired: mustChangePassword && expires <= Date.now(),
    support,
  };
}

export async function requireActor(headers: Headers): Promise<SessionActor> {
  const actor = await getActor(headers);
  if (!actor) throw new UnauthorizedError();
  if (actor.mustChangePassword) throw new PasswordChangeRequiredError();
  return actor;
}

/** ADMIN ou STAFF (area /admin). Quem e de cliente recebe 403. */
export async function requireStaffArea(headers: Headers): Promise<SessionActor> {
  const actor = await requireActor(headers);
  assertStaffArea(actor);
  return actor;
}

export async function requireAdmin(headers: Headers): Promise<SessionActor> {
  const actor = await requireActor(headers);
  assertAdmin(actor);
  return actor;
}

/** Pessoa de cliente (area /portal). ADMIN e STAFF nao tem "cliente ativo" e sao encaminhados ao /admin. */
export async function requireClientUser(headers: Headers): Promise<SessionActor> {
  const actor = await requireActor(headers);
  if (actor.role !== "USER") throw new ForbiddenError();
  return actor;
}
