-- Reverte 20261212100000_fase46_lote2. As copias de seguranca de itens excluidos por esta funcao (kind 'item') sao apagadas.
BEGIN;
DROP FUNCTION nexo_purge_item(text, uuid, uuid, uuid, text, boolean);
DROP FUNCTION purge_take_notices(jsonb, uuid, uuid[]);
DELETE FROM purge_snapshots WHERE kind = 'item';
ALTER TABLE purge_snapshots DROP CONSTRAINT purge_snapshots_kind_check;
ALTER TABLE purge_snapshots ADD CONSTRAINT purge_snapshots_kind_check CHECK (kind IN ('client', 'plan', 'subscription'));
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261212100000_fase46_lote2';
COMMIT;
