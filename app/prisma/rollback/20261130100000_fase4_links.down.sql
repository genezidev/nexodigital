-- Desfaz 20261130100000_fase4_links. Rodar com o dono do banco, so em dev/teste.
-- Em producao, a volta e restaurar o backup tirado antes da migration. Apaga TODAS as paginas, botoes e numeros de links.
-- Apos rodar, apague a linha desta migration em _prisma_migrations para poder reaplicar.
DROP TRIGGER IF EXISTS link_metrics_guard ON link_metrics;
DROP FUNCTION IF EXISTS link_metrics_guard();
DROP TABLE IF EXISTS link_metrics;
DROP TABLE IF EXISTS link_buttons;
DROP TABLE IF EXISTS link_pages;
