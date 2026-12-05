-- Reverte 20261211100000_fase46_lote1. Perde as decisoes do cliente sobre roteiros e os avisos desses dois tipos.
BEGIN;
DELETE FROM notifications WHERE "type" IN ('SCRIPT_APPROVED', 'SCRIPT_CHANGES_REQUESTED');
ALTER TABLE notifications DROP CONSTRAINT notifications_values_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_values_check CHECK (
  "type" IN ('CONTENT_SENT_FOR_APPROVAL', 'CONTENT_APPROVED', 'CONTENT_CHANGES_REQUESTED', 'COMMENT_ADDED',
             'SCRIPT_SENT', 'SCRIPT_AWAITING_APPROVAL', 'RECORDING_SUBMITTED', 'RECORDING_RERECORD_REQUESTED', 'INVITATION_ACCEPTED',
             'INVOICE_ISSUED', 'PAYMENT_RECORDED', 'REPORT_PUBLISHED', 'CONTRACT_SHARED',
             'INVOICE_DUE_SOON', 'INVOICE_OVERDUE', 'IMPROVEMENT_SHARED', 'MEETING_SHARED', 'REMINDER', 'APPROVAL_PENDING', 'RECORDING_PENDING', 'MEETING_TOMORROW', 'CYCLE_ENDING', 'SECURITY_ALERT')
  AND char_length(btrim("title")) BETWEEN 1 AND 160
  AND ("detail" IS NULL OR char_length("detail") <= 200)
  AND char_length("client_name") BETWEEN 1 AND 120
  AND char_length("href") BETWEEN 2 AND 300
  AND "href" ~ '^/[A-Za-z0-9/_?=&.%-]*$' AND "href" !~ '^//');

DROP POLICY improvements_select ON improvements;
CREATE POLICY improvements_select ON improvements FOR SELECT TO nexo_app
  USING (app_in_scope(client_id) AND (app_is_agency() OR app_is_system() OR (visibility = 'COMPARTILHADO' AND status = 'CONCLUIDA')));

DROP FUNCTION nexo_purge_plan_version(uuid, uuid, text, boolean);
DROP FUNCTION nexo_reminder_deliveries(uuid[]);
DROP FUNCTION nexo_script_decide(uuid, text);
DROP TRIGGER scripts_decision_guard ON scripts;
DROP FUNCTION scripts_decision_guard();
ALTER TABLE scripts DROP CONSTRAINT scripts_client_decided_by_fkey;
ALTER TABLE scripts DROP CONSTRAINT scripts_client_decision_check;
ALTER TABLE scripts DROP COLUMN client_decided_by, DROP COLUMN client_decided_at, DROP COLUMN client_decision;
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261211100000_fase46_lote1';
COMMIT;
