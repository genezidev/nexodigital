import type { Db } from "@/server/db/client";
import { withOwnRows } from "@/server/db/scope";
import { listMyClientsForActor } from "@/server/services/clients";
import { getEmailPreferences } from "@/server/services/preferences";

// LGPD (spec 0013): copia dos dados da PROPRIA pessoa. O userId vem da sessao. Nunca leva senha, token, segredo do
// segundo fator, chave de notificacao nem dado de outra pessoa.
export async function exportMyData(db: Db, userId: string) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { name: true, email: true, createdAt: true, lastLoginAt: true, themePreference: true, twoFactorEnabled: true } });
  if (!user) throw new Error("Usuario nao encontrado.");
  const sessions = await db.session.findMany({ where: { userId, impersonatedBy: null }, orderBy: { createdAt: "desc" }, select: { createdAt: true, expiresAt: true, ipAddress: true, userAgent: true } });
  const clients = await listMyClientsForActor(db, userId);
  const emailPreferences = await getEmailPreferences(db, userId);
  const { notifications, devices } = await withOwnRows(db, userId, async (tx) => ({
    notifications: await tx.notification.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, select: { createdAt: true, readAt: true, clientName: true, title: true, detail: true } }),
    devices: await tx.pushSubscription.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
  }));
  return {
    geradoEm: new Date(),
    conta: { nome: user.name, email: user.email, criadaEm: user.createdAt, ultimoAcesso: user.lastLoginAt, tema: user.themePreference, segundoFator: user.twoFactorEnabled === true },
    empresas: clients.map((c) => ({ nome: c.name, papel: c.role })),
    sessoes: sessions.map((s) => ({ inicio: s.createdAt, expira: s.expiresAt, ip: s.ipAddress, aparelho: s.userAgent })),
    avisosPorEmail: emailPreferences,
    aparelhosComNotificacao: devices.map((d) => ({ ativadaEm: d.createdAt })),
    avisos: notifications.map((n) => ({ em: n.createdAt, lidoEm: n.readAt, empresa: n.clientName, titulo: n.title, detalhe: n.detail })),
  };
}
