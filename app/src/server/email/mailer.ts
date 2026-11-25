import { getServerEnv } from "@/server/config/env";

export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export class EmailDeliveryError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "EmailDeliveryError";
  }
}

const TIMEOUT_MS = 8000;

/**
 * Envia um e-mail pelo Resend (API REST, sem dependencia nova). Nunca registra destinatario, assunto,
 * corpo nem chave: so o status HTTP. Lanca EmailDeliveryError em qualquer falha; quem chama decide o que fazer.
 */
export async function sendEmail(message: OutgoingEmail, fetchImpl: typeof fetch = fetch): Promise<void> {
  const env = getServerEnv();
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) throw new EmailDeliveryError("Envio de e-mail nao configurado.");
  let response: Response;
  try {
    response = await fetchImpl(`${env.RESEND_API_URL}/emails`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: [message.to], subject: message.subject, html: message.html, text: message.text }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: "error",
    });
  } catch {
    throw new EmailDeliveryError("Falha de rede ao enviar e-mail.");
  }
  if (!response.ok) throw new EmailDeliveryError(`O provedor recusou o envio (HTTP ${response.status}).`, response.status);
}
