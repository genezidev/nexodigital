// Cria (ou promove) um ADMIN no banco de DESENVOLVIMENTO, com senha aleatoria descartada: a pessoa define a propria
// senha por "Esqueci minha senha" (e-mail do Resend). Recusa qualquer destino que nao seja nexo_dev local.
// Em producao o primeiro ADMIN nasce de scripts/provisionar-producao.mjs (docs/runbook-producao.md).
// Uso: node scripts/criar-admin-dev.mjs email@exemplo.com "Nome"
import "dotenv/config";
import { randomBytes, randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import pg from "pg";

const [email, name = "Administrador"] = process.argv.slice(2);
const url = process.env.DATABASE_MIGRATE_URL;
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error("Uso: node scripts/criar-admin-dev.mjs email@exemplo.com \"Nome\"");
  process.exit(2);
}
if (process.env.NODE_ENV === "production" || !url) {
  console.error("Recusado: sem DATABASE_MIGRATE_URL ou em producao.");
  process.exit(2);
}
const parsed = new URL(url);
if (!["127.0.0.1", "localhost"].includes(parsed.hostname) || parsed.pathname !== "/nexo_dev") {
  console.error("Recusado: o destino precisa ser nexo_dev em 127.0.0.1/localhost.");
  process.exit(2);
}

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await client.query("BEGIN");
  const mail = email.trim().toLowerCase();
  let id;
  const found = await client.query("SELECT id FROM users WHERE email = $1", [mail]);
  if (found.rows[0]) {
    id = found.rows[0].id;
    await client.query("UPDATE users SET role = 'ADMIN', email_verified = true WHERE id = $1", [id]);
  } else {
    id = randomUUID();
    await client.query("INSERT INTO users (id, name, email, email_verified, role, created_at, updated_at) VALUES ($1, $2, $3, true, 'ADMIN', now(), now())", [id, name, mail]);
  }
  const hash = await hashPassword(randomBytes(32).toString("base64url"));
  const acc = await client.query("SELECT id FROM accounts WHERE user_id = $1 AND provider_id = 'credential'", [id]);
  if (!acc.rows[0]) {
    await client.query("INSERT INTO accounts (id, user_id, provider_id, account_id, password, created_at, updated_at) VALUES ($1, $2, 'credential', $3, $4, now(), now())", [randomUUID(), id, id, hash]);
  }
  await client.query("COMMIT");
  console.log(`ADMIN pronto em nexo_dev: ${mail}. Defina a senha por "Esqueci minha senha".`);
} catch (error) {
  await client.query("ROLLBACK");
  console.error("Falhou:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await client.end();
}
