-- Fase 4.5, lote E parte 3 (spec 0007): remover um registro de publicacao feito por engano. Nada e apagado: o registro vira
-- CANCELADO e INTERNO (some para o cliente), continua marcado e fica na lista e na auditoria da agencia. Pecas do fluxo
-- normal continuam sem poder sair de PUBLICADO.
-- Reversao: prisma/rollback/20261208100000_fase45_remover_registro.down.sql

ALTER TABLE contents DROP CONSTRAINT contents_registered_check;
ALTER TABLE contents ADD CONSTRAINT contents_registered_check CHECK (
  NOT registered_published
  OR (published_at IS NOT NULL AND publication_url IS NOT NULL AND current_version_id IS NULL
      AND (status IN ('PUBLICADO', 'ANALISADO') OR (status = 'CANCELADO' AND visibility = 'INTERNO'))));
