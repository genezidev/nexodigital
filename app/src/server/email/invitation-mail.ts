import "server-only";
import { INVITATION_TTL_MS } from "@/server/services/invitations";
import { isEmailDeliveryAvailable } from "@/server/config/email";
import { sendEmail } from "./mailer";
import { invitationEmail } from "./templates";

/** Tenta enviar o convite por e-mail. Devolve true so se o provedor aceitou; qualquer falha devolve false (o link continua sendo mostrado). */
export async function trySendInvitationEmail(to: string, url: string): Promise<boolean> {
  if (!isEmailDeliveryAvailable()) return false;
  try {
    await sendEmail({ to, ...invitationEmail({ url, days: Math.round(INVITATION_TTL_MS / 86_400_000) }) });
    return true;
  } catch (error) {
    console.error("[email] convite nao enviado:", error instanceof Error ? error.name : "erro");
    return false;
  }
}
