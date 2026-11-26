import type { ThemePreference } from "@/generated/prisma/enums";
import { systemContextForSelfProfile } from "@/server/authorization/context";
import type { Db } from "@/server/db/client";
import { withSystemScoped } from "@/server/db/scope";
import { recordSystemAudit } from "@/server/repositories/audit";

// Preferencia da PROPRIA pessoa (userId vem da sessao): users nao tem client_id nem RLS.
export async function setThemePreference(db: Db, userId: string, theme: ThemePreference) {
  await db.user.update({ where: { id: userId }, data: { themePreference: theme } });
}

/**
 * A pessoa troca o PROPRIO nome (D-0028). So o nome: e-mail (identidade de login) e papel continuam so com a agencia.
 * O userId vem da sessao, nunca do corpo. Auditoria sem o nome em claro alem do antes/depois do proprio registro.
 */
export async function setOwnName(db: Db, userId: string, name: string): Promise<{ name: string; changed: boolean }> {
  return withSystemScoped(db, systemContextForSelfProfile(userId), async (s) => {
    const current = await s.tx.user.findUnique({ where: { id: userId }, select: { name: true } });
    if (!current) throw new Error("Usuario nao encontrado.");
    if (current.name === name) return { name, changed: false };
    await s.tx.user.update({ where: { id: userId }, data: { name } });
    await recordSystemAudit(s, { action: "user.name_changed", entityType: "user", entityId: userId, diff: { from: current.name, to: name } });
    return { name, changed: true };
  });
}
