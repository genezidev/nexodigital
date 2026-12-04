// Saida de emergencia do segundo fator (spec 0009): para o ADMIN que perdeu o celular E os codigos de recuperacao.
// Roda so dentro da VPS, com o DONO do banco (DATABASE_MIGRATE_URL):
//
//   node scripts/mfa-emergencia.mjs --ambiente=producao --confirmo=producao --email=voce@exemplo.com
//
// Remove o segundo fator DAQUELA conta ADMIN, derruba as sessoes, os aparelhos confiaveis e os links pendentes, grava a
// auditoria e avisa os administradores no sino. A senha nao muda. Nada secreto e lido nem impresso.
import { pathToFileURL } from "node:url";
import pg from "pg";
import { autorizarDestino, Recusa } from "./provisionar-producao.mjs";

function lerArgumentos(argv) {
  const out = {};
  for (const arg of argv) {
    if (arg.startsWith("--ambiente=")) out.ambiente = arg.slice(11);
    else if (arg.startsWith("--confirmo=")) out.confirmo = arg.slice(11);
    else if (arg.startsWith("--email=")) out.email = arg.slice(8).trim().toLowerCase();
    else throw new Recusa(`Argumento desconhecido: ${arg.split("=")[0]}.`);
  }
  return out;
}

export async function removerSegundoFator(argv = process.argv.slice(2), env = process.env) {
  const args = lerArgumentos(argv);
  const alvo = autorizarDestino(args.ambiente, env.DATABASE_MIGRATE_URL, env.PROVISIONAR_HOST_PERMITIDO);
  if (args.confirmo !== args.ambiente) throw new Recusa(`Confirme com --confirmo=${args.ambiente}. Nada foi alterado.`);
  if (!args.email) throw new Recusa("Informe --email= da conta do administrador. Nada foi alterado.");

  const client = new pg.Client({ connectionString: env.DATABASE_MIGRATE_URL });
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.system', 'on', true)");
    const achado = await client.query("SELECT id, name, two_factor_enabled FROM users WHERE lower(email) = $1 AND role = 'ADMIN' FOR UPDATE", [args.email]);
    if (achado.rowCount !== 1) throw new Recusa("Nao ha administrador com este e-mail. Nada foi alterado.", 3);
    const { id, name } = achado.rows[0];
    const removido = await client.query("DELETE FROM two_factor WHERE user_id = $1::uuid", [id]);
    if (removido.rowCount === 0 && !achado.rows[0].two_factor_enabled) throw new Recusa("Esta conta nao tem segundo fator. Nada foi alterado.", 3);
    await client.query("UPDATE users SET two_factor_enabled = false, updated_at = now() WHERE id = $1::uuid", [id]);
    const sessoes = await client.query("DELETE FROM sessions WHERE user_id = $1::uuid", [id]);
    await client.query("DELETE FROM verifications WHERE value = $1::text", [id]);
    await client.query(
      "INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, diff) VALUES ($1::uuid, 'mfa.emergency_reset', 'user', $2::text, $3::jsonb)",
      [id, id, JSON.stringify({ via: "mfa-emergencia", ambiente: args.ambiente, sessoesEncerradas: sessoes.rowCount })],
    );
    await client.query(
      `INSERT INTO notifications (user_id, client_name, type, title, detail, href)
       SELECT u.id, 'Segurança', 'SECURITY_ALERT', 'Segundo fator removido por emergência', left('Conta de ' || $1::text, 200), '/admin/settings'
         FROM users u WHERE u.role = 'ADMIN' AND NOT u.banned`,
      [name],
    );
    await client.query("COMMIT");
    return `Segundo fator removido em ${alvo.host}:${alvo.porta}/${alvo.banco}. Sessoes encerradas: ${sessoes.rowCount}. Entre com a senha e ative de novo.`;
  } catch (erro) {
    await client.query("ROLLBACK").catch(() => undefined);
    if (erro instanceof Recusa) throw erro;
    const codigo = typeof erro?.code === "string" ? erro.code : "desconhecido";
    throw new Recusa(`Falha (SQLSTATE ${codigo}); nada foi alterado.`, 1);
  } finally {
    await client.end().catch(() => undefined);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  removerSegundoFator().then(
    (mensagem) => {
      console.log(mensagem);
      process.exit(0);
    },
    (erro) => {
      console.error(erro instanceof Recusa ? erro.message : "Erro inesperado (nada foi alterado).");
      process.exit(erro instanceof Recusa ? erro.codigo : 1);
    },
  );
}
