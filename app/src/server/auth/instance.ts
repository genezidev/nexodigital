import "server-only";
import { isEmailDeliveryAvailable } from "@/server/config/email";
import { sendEmail } from "@/server/email/mailer";
import { resetPasswordEmail } from "@/server/email/templates";
import { getServerEnv } from "@/server/config/env";
import { getDb } from "@/server/db/client";
import { createAuth, type Auth } from "@/server/auth/auth";

const globalForAuth = globalThis as unknown as { __nexoAuth?: Auth };

/** Instancia unica do Better Auth (criada sob demanda: o build nao precisa de segredo nem de banco). */
export function getAuth(): Auth {
  if (!globalForAuth.__nexoAuth) {
    const env = getServerEnv();
    globalForAuth.__nexoAuth = createAuth(getDb(), {
      secret: env.BETTER_AUTH_SECRET,
      baseURL: env.APP_URL,
      // Sem RESEND_API_KEY/EMAIL_FROM nao ha entrega: o Better Auth falha de forma explicita (a rota ja responde 503 antes).
      sendResetPassword: isEmailDeliveryAvailable()
        ? async ({ email, url }) => {
            // Falha de envio nunca vira resposta diferente (nao revela se a conta existe) nem log com dado pessoal.
            try {
              await sendEmail({ to: email, ...resetPasswordEmail({ url }) });
            } catch (error) {
              console.error("[email] redefinicao de senha nao enviada:", error instanceof Error ? error.name : "erro");
            }
          }
        : undefined,
    });
  }
  return globalForAuth.__nexoAuth;
}
