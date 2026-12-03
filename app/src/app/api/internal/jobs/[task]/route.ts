import { createHash, timingSafeEqual } from "node:crypto";
import { getServerEnv } from "@/server/config/env";
import { getDb } from "@/server/db/client";
import { NotFoundError } from "@/server/errors";
import { route } from "@/server/http/handler";
import { json } from "@/server/http/respond";
import { runDaily, runDrain } from "@/server/services/email-jobs";

// Tarefas agendadas, chamadas pelo cron da VPS (de dentro do container, com o Origin do app). Sem JOB_SECRET a rota nao
// existe; segredo errado responde o MESMO 404 (nada indica que a rota existe). Nao ha sessao nem dado de pessoa aqui.
//   daily : lembretes de cobranca, resumo diario e envio da fila (uma vez por dia, 08:00)
//   drain : lembretes na hora marcada, fila de e-mail e fila de push (a cada 5 minutos)
function secretMatches(given: string | null, expected: string): boolean {
  if (!given) return false;
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export const POST = route<{ task: string }>(async (req, { params, requestId }) => {
  const secret = getServerEnv().JOB_SECRET;
  if (!secret || !secretMatches(req.headers.get("x-job-secret"), secret)) throw new NotFoundError();
  if (params.task === "daily") return json(await runDaily(getDb()), 200, requestId);
  if (params.task === "drain") return json(await runDrain(getDb()), 200, requestId);
  throw new NotFoundError();
});
