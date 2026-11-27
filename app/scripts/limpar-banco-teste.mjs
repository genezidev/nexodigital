// Recria o banco de TESTE (nexo_test) do zero e reaplica as migrations. Uso: node scripts/limpar-banco-teste.mjs
// Roda antes do e2e (quality/checks.json): os testes de integracao acumulam planos, pessoas e avisos a cada execucao e a tela de
// planos nao pagina, entao um banco de teste cheio deixa o e2e lento. O e2e recria o seed no inicio.
// Por que recriar e nao esvaziar: os gatilhos de imutabilidade (comments, auditoria...) barram TRUNCATE, e eles devem continuar assim.
// Recusa qualquer destino que nao seja 127.0.0.1/localhost com banco nexo_test.
import "dotenv/config";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";

const url = process.env.TEST_DATABASE_MIGRATE_URL;
if (!url) {
  console.error("Defina TEST_DATABASE_MIGRATE_URL em app/.env (veja .env.example).");
  process.exit(2);
}
const alvo = new URL(url);
if (!["127.0.0.1", "localhost"].includes(alvo.hostname) || alvo.pathname !== "/nexo_test") {
  console.error("Recusado: destino precisa ser nexo_test em 127.0.0.1/localhost.");
  process.exit(2);
}

// Conecta no banco administrativo `postgres` com as mesmas credenciais do dono.
const admin = new URL(url);
admin.pathname = "/postgres";
const client = new pg.Client({ connectionString: admin.toString() });
await client.connect();
try {
  await client.query("DROP DATABASE IF EXISTS nexo_test WITH (FORCE)");
  const dono = decodeURIComponent(alvo.username).replaceAll('"', '""');
  await client.query(`CREATE DATABASE nexo_test OWNER "${dono}"`);
} finally {
  await client.end();
}
console.log("Banco nexo_test recriado. Aplicando migrations...");

const migrar = fileURLToPath(new URL("./db-migrar.mjs", import.meta.url));
const r = spawnSync(process.execPath, [migrar, "test"], { stdio: "inherit", env: process.env });
process.exit(r.status ?? 1);
