-- Reverte 20261208100000_fase45_remover_registro. So funciona se nenhum registro tiver sido removido (a restricao antiga
-- nao aceita registro cancelado); havendo, a transacao falha inteira e nada muda. A versao anterior do app funciona com a
-- restricao nova, entao voltar a imagem NAO exige rodar este arquivo.
BEGIN;
ALTER TABLE contents DROP CONSTRAINT contents_registered_check;
ALTER TABLE contents ADD CONSTRAINT contents_registered_check CHECK (
  NOT registered_published
  OR (status IN ('PUBLICADO', 'ANALISADO') AND published_at IS NOT NULL AND publication_url IS NOT NULL AND current_version_id IS NULL));
DELETE FROM _prisma_migrations WHERE migration_name = '20261208100000_fase45_remover_registro';
COMMIT;
