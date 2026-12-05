import type { Db } from "@/server/db/client";
import { withOwnRows, type Tx } from "@/server/db/scope";
import {
  countOwnUnread,
  insertNotifications,
  listOwnNotifications,
  markAllOwnRead,
  markOwnRead,
  recipientIds,
  type NotificationAudience,
} from "@/server/repositories/notifications";

// Sino de notificacoes (spec 0003, lote 2). Quem e avisado e decidido no banco (notification_recipients); o texto e o
// destino sao montados aqui, uma vez, e gravados. Aviso e "melhor esforco": se falhar, a acao principal nao falha.

export type NotificationType =
  | "CONTENT_SENT_FOR_APPROVAL"
  | "CONTENT_APPROVED"
  | "CONTENT_CHANGES_REQUESTED"
  | "COMMENT_ADDED"
  | "SCRIPT_SENT"
  | "SCRIPT_AWAITING_APPROVAL"
  | "SCRIPT_APPROVED"
  | "SCRIPT_CHANGES_REQUESTED"
  | "RECORDING_SUBMITTED"
  | "RECORDING_RERECORD_REQUESTED"
  | "INVITATION_ACCEPTED"
  | "INVOICE_ISSUED"
  | "PAYMENT_RECORDED"
  | "REPORT_PUBLISHED"
  | "CONTRACT_SHARED"
  | "IMPROVEMENT_SHARED"
  | "MEETING_SHARED"
  | "APPROVAL_PENDING"
  | "RECORDING_PENDING"
  | "MEETING_TOMORROW"
  | "CYCLE_ENDING";

const TITLE: Record<NotificationType, string> = {
  CONTENT_SENT_FOR_APPROVAL: "Peça aguardando a sua aprovação",
  CONTENT_APPROVED: "Peça aprovada pelo cliente",
  CONTENT_CHANGES_REQUESTED: "O cliente pediu ajustes",
  COMMENT_ADDED: "Novo comentário",
  SCRIPT_SENT: "Novo roteiro para você",
  SCRIPT_AWAITING_APPROVAL: "Roteiro aguardando a sua aprovação",
  SCRIPT_APPROVED: "Roteiro aprovado pelo cliente",
  SCRIPT_CHANGES_REQUESTED: "O cliente pediu ajuste no roteiro",
  RECORDING_SUBMITTED: "Gravação enviada pelo cliente",
  RECORDING_RERECORD_REQUESTED: "Pedido de nova gravação",
  INVITATION_ACCEPTED: "Convite aceito",
  INVOICE_ISSUED: "Nova cobrança disponível",
  PAYMENT_RECORDED: "Pagamento registrado",
  REPORT_PUBLISHED: "Novo relatório publicado",
  CONTRACT_SHARED: "Contrato disponível para você",
  IMPROVEMENT_SHARED: "Melhoria compartilhada com você",
  MEETING_SHARED: "Reunião compartilhada com você",
  APPROVAL_PENDING: "Ainda falta a sua aprovação",
  RECORDING_PENDING: "Gravação pendente",
  MEETING_TOMORROW: "Reunião amanhã",
  CYCLE_ENDING: "Ciclo perto do fim",
};

export type NotificationTarget = { kind: "content" | "script" | "invoice" | "report" | "contract" | "improvement" | "meeting"; id: string } | { kind: "client" };

/** Caminho interno de destino, por quem recebe (agencia ou cliente). Nunca vem de texto livre. */
export function notificationHref(audience: NotificationAudience, clientId: string, target: NotificationTarget): string {
  const agency = audience === "AGENCY";
  if (target.kind === "client") return `/admin/clients/${clientId}`;
  // Financeiro e contrato: o dono abre a lista/detalhe do portal; a agencia, a tela do cliente escolhido.
  if (target.kind === "invoice") return agency ? `/admin/finance/${target.id}?client=${clientId}` : `/portal/finance/${target.id}`;
  if (target.kind === "improvement") return agency ? `/admin/improvements?client=${clientId}` : `/portal/improvements`;
  if (target.kind === "meeting") return agency ? `/admin/meetings?client=${clientId}` : `/portal/meetings`;
  if (target.kind === "contract") return agency ? `/admin/contracts?client=${clientId}` : `/portal/contracts`;
  if (target.kind === "report") return agency ? `/admin/reports/${target.id}?client=${clientId}` : `/portal/reports/${target.id}`;
  const area = target.kind === "content" ? "contents" : "scripts";
  return agency ? `/admin/${area}/${target.id}?client=${clientId}` : `/portal/${area}/${target.id}`;
}

export interface NotifyInput {
  clientId: string;
  audience: NotificationAudience;
  type: NotificationType;
  /** A propria pessoa que fez a acao nao e avisada dela. */
  excludeUserId?: string | null;
  target: NotificationTarget;
  /** Titulo da peca/roteiro ou nome da pessoa (so exibicao). */
  detail?: string | null;
}

/**
 * Cria os avisos dentro da transacao ATUAL (a mesma da acao), com ponto de salvamento: se algo falhar aqui, so os avisos
 * se desfazem e a acao principal segue. Nunca registra o texto em log, so o nome do erro.
 */
export async function notify(tx: Tx, input: NotifyInput): Promise<void> {
  await tx.$executeRaw`SAVEPOINT notificar`;
  try {
    const ids = (await recipientIds(tx, input.clientId, input.audience)).filter((id) => id !== input.excludeUserId);
    if (ids.length === 0) {
      await tx.$executeRaw`RELEASE SAVEPOINT notificar`;
      return;
    }
    const client = await tx.client.findUnique({ where: { id: input.clientId }, select: { name: true } });
    const href = notificationHref(input.audience, input.clientId, input.target);
    const detail = input.detail ? input.detail.slice(0, 200) : null;
    await insertNotifications(
      tx,
      ids.map((userId) => ({
        userId,
        clientId: input.clientId,
        clientName: (client?.name ?? "Cliente").slice(0, 120),
        type: input.type,
        title: TITLE[input.type],
        detail,
        href,
        entityType: input.target.kind,
        entityId: input.target.kind === "client" ? input.clientId : input.target.id,
      })),
    );
    await tx.$executeRaw`RELEASE SAVEPOINT notificar`;
  } catch (error) {
    await tx.$executeRaw`ROLLBACK TO SAVEPOINT notificar`;
    console.error("[notificacoes] aviso nao criado:", error instanceof Error ? error.name : "erro");
  }
}

// ---------- Leitura e leitura marcada (da PROPRIA pessoa; o userId vem da sessao) ----------

export const NOTIFICATION_PAGE = 20;

export async function loadMyNotifications(db: Db, userId: string, limit: number = NOTIFICATION_PAGE) {
  return withOwnRows(db, userId, async (tx) => {
    const [items, unread] = await Promise.all([listOwnNotifications(tx, userId, Math.min(Math.max(limit, 1), 50)), countOwnUnread(tx, userId)]);
    return { unread, items };
  });
}

export async function markNotificationRead(db: Db, userId: string, id: string, now: Date = new Date()) {
  return withOwnRows(db, userId, (tx) => markOwnRead(tx, userId, id, now));
}

export async function markAllNotificationsRead(db: Db, userId: string, now: Date = new Date()) {
  return withOwnRows(db, userId, (tx) => markAllOwnRead(tx, userId, now));
}
