-- Volta da migration 20261205100000_fase45_suporte. Quem tinha senha temporaria passa a usa-la sem exigencia de troca.
BEGIN;
DROP TRIGGER IF EXISTS accounts_password_changed ON accounts;
DROP FUNCTION IF EXISTS accounts_password_changed();
ALTER TABLE users DROP COLUMN IF EXISTS must_change_password, DROP COLUMN IF EXISTS temp_password_expires_at;
DELETE FROM _prisma_migrations WHERE migration_name = '20261205100000_fase45_suporte';
COMMIT;
