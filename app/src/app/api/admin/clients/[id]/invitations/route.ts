import { trySendInvitationEmail } from "@/server/email/invitation-mail";
import { getServerEnv } from "@/server/config/env";
import { getDb } from "@/server/db/client";
import { requireAdmin } from "@/server/http/actor";
import { parseBody, route } from "@/server/http/handler";
import { json } from "@/server/http/respond";
import { resolveAdminClientContext } from "@/server/services/access";
import { createInvitation } from "@/server/services/invitations";
import { inviteSchema } from "@/lib/schemas";

// Cria o convite e devolve o link UMA vez (o token em claro nao e gravado: so o hash).
// `emailSent` so e true se o Resend aceitou o envio; o link e devolvido de qualquer forma (a interface o mostra para copiar).
export const POST = route<{ id: string }>(async (req, { params, requestId }) => {
  const actor = await requireAdmin(req.headers);
  const input = await parseBody(req, inviteSchema);
  const db = getDb();
  const ctx = await resolveAdminClientContext(db, actor, params.id);
  const created = await createInvitation(db, ctx, input);
  const link = `${new URL(getServerEnv().APP_URL).origin}/invite/${created.token}`;
  const emailSent = await trySendInvitationEmail(input.email, link);
  return json(
    { invitationId: created.invitationId, link, expiresAt: created.expiresAt.toISOString(), emailSent },
    201,
    requestId,
  );
});
