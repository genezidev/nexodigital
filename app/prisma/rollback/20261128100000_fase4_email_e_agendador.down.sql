-- Desfaz 20261128100000_fase4_email_e_agendador. Rodar com o dono do banco, so em dev/teste.
-- Em producao, a volta e restaurar o backup tirado antes da migration. Apaga a fila de e-mail e as preferencias.
-- Apos rodar, apague a linha desta migration em _prisma_migrations para poder reaplicar.
DROP FUNCTION IF EXISTS outbox_immediate_notification(uuid);
DROP FUNCTION IF EXISTS outbox_digest_items(uuid, int);
DROP FUNCTION IF EXISTS enqueue_daily_digests(text, timestamptz);
DROP TRIGGER IF EXISTS notifications_enqueue_email ON notifications;
DROP FUNCTION IF EXISTS notifications_enqueue_email();
DROP TABLE IF EXISTS email_outbox;
DROP TABLE IF EXISTS notification_preferences;
DELETE FROM notifications WHERE type IN ('INVOICE_DUE_SOON', 'INVOICE_OVERDUE');
DROP INDEX IF EXISTS notifications_dedup_key_idx;
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_dedup_key_check;
ALTER TABLE notifications DROP COLUMN IF EXISTS dedup_key;
ALTER TABLE notifications DROP CONSTRAINT notifications_values_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_values_check CHECK (
  "type" IN ('CONTENT_SENT_FOR_APPROVAL', 'CONTENT_APPROVED', 'CONTENT_CHANGES_REQUESTED', 'COMMENT_ADDED',
             'SCRIPT_SENT', 'SCRIPT_AWAITING_APPROVAL', 'RECORDING_SUBMITTED', 'RECORDING_RERECORD_REQUESTED', 'INVITATION_ACCEPTED',
             'INVOICE_ISSUED', 'PAYMENT_RECORDED', 'REPORT_PUBLISHED', 'CONTRACT_SHARED')
  AND char_length(btrim("title")) BETWEEN 1 AND 160
  AND ("detail" IS NULL OR char_length("detail") <= 200)
  AND char_length("client_name") BETWEEN 1 AND 120
  AND char_length("href") BETWEEN 2 AND 300
  AND "href" ~ '^/[A-Za-z0-9/_?=&.%-]*$' AND "href" !~ '^//');
