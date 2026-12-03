-- Reverte 20261207100000_fase45_post_publicado. As pecas registradas continuam como publicadas, mas PERDEM a marca de
-- "registrada sem aprovacao".
BEGIN;
DROP TRIGGER contents_registered_guard ON contents;
DROP FUNCTION contents_registered_guard();
ALTER TABLE contents DROP CONSTRAINT contents_registered_check;
ALTER TABLE contents DROP COLUMN "registered_published";
DELETE FROM _prisma_migrations WHERE migration_name = '20261207100000_fase45_post_publicado';
COMMIT;
