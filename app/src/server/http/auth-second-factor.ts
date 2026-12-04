import "server-only";
import { getDb } from "@/server/db/client";
import { markSignedInFrom } from "@/server/http/auth-guard";
import { json } from "@/server/http/respond";
import { alertBackupCodeUsed, claimTotpCode } from "@/server/services/mfa";

// O que o app faz depois da resposta do Better Auth no login com segundo fator (spec 0009).

interface Body {
  twoFactorRedirect?: boolean;
  token?: string;
  user?: { id?: string; email?: string };
}

const read = async (response: Response): Promise<Body> => ((await response.clone().json().catch(() => null)) as Body | null) ?? {};
const signedIn = (userId: string) => getDb().user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });

/** Resposta do login por senha: verdadeiro quando ainda falta o codigo. */
export async function finishSignIn(response: Response): Promise<boolean> {
  if (response.status !== 200) return false;
  const body = await read(response);
  if (body.twoFactorRedirect) return true;
  // Aparelho confiavel: entrou direto numa conta com segundo fator (ver o gatilho de sessao em auth.ts).
  if (body.user?.id) await signedIn(body.user.id);
  return false;
}

/** Resposta da conferencia do codigo: recusa repeticao, registra o acesso e avisa quando foi um codigo de recuperacao. */
export async function finishSecondFactor(req: Request, path: string, sent: Request, response: Response, requestId: string): Promise<Response> {
  if (response.status !== 200) return response;
  const body = await read(response);
  const userId = body.user?.id;
  if (!userId || !body.token) return response;
  const db = getDb();
  if (path === "/two-factor/verify-totp") {
    const { code } = (await sent.json()) as { code: string };
    if (!(await claimTotpCode(db, userId, code))) {
      // A sessao que o Better Auth acabou de criar morre aqui, e os cookies dela nao seguem para o navegador.
      await db.session.deleteMany({ where: { token: body.token } });
      return json({ code: "CODE_ALREADY_USED", message: "Codigo ja usado." }, 401, requestId);
    }
  } else {
    await alertBackupCodeUsed(db, userId).catch((error) => console.error("[mfa] aviso de codigo de recuperacao falhou:", error instanceof Error ? error.name : "erro"));
  }
  await signedIn(userId);
  if (body.user?.email) await markSignedInFrom(req, body.user.email);
  return response;
}
