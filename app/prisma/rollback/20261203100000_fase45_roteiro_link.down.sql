-- Desfaz 20261203100000_fase45_roteiro_link. Rodar com o dono do banco, so em dev/teste.
-- Em producao, a volta e restaurar o backup tirado antes da migration. Apaga os links de documento dos roteiros.
-- Apos rodar, apague a linha desta migration em _prisma_migrations para poder reaplicar.
ALTER TABLE "scripts" DROP CONSTRAINT IF EXISTS "scripts_document_url_check";
ALTER TABLE "scripts" DROP COLUMN IF EXISTS "document_url";
