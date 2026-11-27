-- Desfaz 20261129100000_fase4_indicadores. Rodar com o dono do banco, so em dev/teste.
-- Em producao, a volta e restaurar o backup tirado antes da migration. Apaga TODOS os indicadores, contas e importacoes.
-- Apos rodar, apague a linha desta migration em _prisma_migrations para poder reaplicar.
DROP TRIGGER IF EXISTS metric_snapshots_guard ON metric_snapshots;
DROP FUNCTION IF EXISTS metric_snapshots_guard();
DROP TABLE IF EXISTS metric_snapshots;
DROP TABLE IF EXISTS metric_imports;
DROP TABLE IF EXISTS social_accounts;
