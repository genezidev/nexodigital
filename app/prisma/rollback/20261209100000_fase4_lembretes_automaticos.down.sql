-- Volta de 20261209100000_fase4_lembretes_automaticos. Apaga os avisos dos tipos novos (a versao anterior nao os conhece),
-- o controle de repeticao e as colunas. A versao anterior do app funciona com o banco novo: voltar a imagem nao exige isto.
BEGIN;
DELETE FROM email_outbox WHERE notification_id IN (SELECT id FROM notifications WHERE type IN ('APPROVAL_PENDING', 'RECORDING_PENDING', 'MEETING_TOMORROW', 'CYCLE_ENDING'));
DELETE FROM push_outbox WHERE notification_id IN (SELECT id FROM notifications WHERE type IN ('APPROVAL_PENDING', 'RECORDING_PENDING', 'MEETING_TOMORROW', 'CYCLE_ENDING'));
DELETE FROM notifications WHERE type IN ('APPROVAL_PENDING', 'RECORDING_PENDING', 'MEETING_TOMORROW', 'CYCLE_ENDING');
ALTER TABLE notifications DROP CONSTRAINT notifications_values_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_values_check CHECK (
  "type" IN ('CONTENT_SENT_FOR_APPROVAL', 'CONTENT_APPROVED', 'CONTENT_CHANGES_REQUESTED', 'COMMENT_ADDED',
             'SCRIPT_SENT', 'SCRIPT_AWAITING_APPROVAL', 'RECORDING_SUBMITTED', 'RECORDING_RERECORD_REQUESTED', 'INVITATION_ACCEPTED',
             'INVOICE_ISSUED', 'PAYMENT_RECORDED', 'REPORT_PUBLISHED', 'CONTRACT_SHARED',
             'INVOICE_DUE_SOON', 'INVOICE_OVERDUE', 'IMPROVEMENT_SHARED', 'MEETING_SHARED', 'REMINDER')
  AND char_length(btrim("title")) BETWEEN 1 AND 160
  AND ("detail" IS NULL OR char_length("detail") <= 200)
  AND char_length("client_name") BETWEEN 1 AND 120
  AND char_length("href") BETWEEN 2 AND 300
  AND "href" ~ '^/[A-Za-z0-9/_?=&.%-]*$' AND "href" !~ '^//');
DROP TABLE item_followups;
DROP TRIGGER contents_status_since ON contents;
DROP FUNCTION contents_status_since();
DROP TRIGGER scripts_status_since ON scripts;
DROP FUNCTION scripts_status_since();
ALTER TABLE contents DROP COLUMN status_since;
ALTER TABLE scripts DROP COLUMN status_since;
DELETE FROM _prisma_migrations WHERE migration_name = '20261209100000_fase4_lembretes_automaticos';
COMMIT;
