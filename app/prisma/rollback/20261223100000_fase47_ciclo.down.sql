-- Volta a 20261223100000_fase47_ciclo. Perde os periodos ajustados a mao; nenhuma peca e apagada.
BEGIN;
DROP TRIGGER editorial_cycles_period ON editorial_cycles;
DROP FUNCTION editorial_cycles_period();
ALTER TABLE editorial_cycles DROP CONSTRAINT editorial_cycles_period_check;
ALTER TABLE editorial_cycles DROP COLUMN starts_on, DROP COLUMN ends_on;
DROP FUNCTION cycle_anchor(int, int, int);
DELETE FROM _prisma_migrations WHERE migration_name = '20261223100000_fase47_ciclo';
COMMIT;
