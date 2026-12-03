-- Volta da migration 20261206100000_fase45_lembretes_push. Apaga lembretes, inscricoes e a fila de push; os avisos de lembrete
-- ja entregues saem do sino (a versao anterior nao conhece o tipo).
BEGIN;
DROP TRIGGER IF EXISTS notifications_enqueue_push ON notifications;
DROP FUNCTION IF EXISTS notifications_enqueue_push();
DROP FUNCTION IF EXISTS push_item(uuid);
DROP FUNCTION IF EXISTS push_subscribe(text, text, text, text);
DROP TABLE IF EXISTS push_outbox;
DROP TABLE IF EXISTS push_subscriptions;
DROP TABLE IF EXISTS scheduled_reminders;
DROP FUNCTION IF EXISTS scheduled_reminders_guard();
DELETE FROM email_outbox WHERE notification_id IN (SELECT id FROM notifications WHERE type = 'REMINDER');
DELETE FROM notifications WHERE type = 'REMINDER';
ALTER TABLE notifications DROP CONSTRAINT notifications_values_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_values_check CHECK (
  "type" IN ('CONTENT_SENT_FOR_APPROVAL', 'CONTENT_APPROVED', 'CONTENT_CHANGES_REQUESTED', 'COMMENT_ADDED',
             'SCRIPT_SENT', 'SCRIPT_AWAITING_APPROVAL', 'RECORDING_SUBMITTED', 'RECORDING_RERECORD_REQUESTED', 'INVITATION_ACCEPTED',
             'INVOICE_ISSUED', 'PAYMENT_RECORDED', 'REPORT_PUBLISHED', 'CONTRACT_SHARED',
             'INVOICE_DUE_SOON', 'INVOICE_OVERDUE', 'IMPROVEMENT_SHARED', 'MEETING_SHARED')
  AND char_length(btrim("title")) BETWEEN 1 AND 160
  AND ("detail" IS NULL OR char_length("detail") <= 200)
  AND char_length("client_name") BETWEEN 1 AND 120
  AND char_length("href") BETWEEN 2 AND 300
  AND "href" ~ '^/[A-Za-z0-9/_?=&.%-]*$' AND "href" !~ '^//');
CREATE OR REPLACE FUNCTION notifications_enqueue_email() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  IF NEW.type IN ('INVOICE_ISSUED', 'REPORT_PUBLISHED')
     AND COALESCE((SELECT p.email_immediate FROM notification_preferences p WHERE p.user_id = NEW.user_id), true) THEN
    INSERT INTO email_outbox (user_id, kind, notification_id, dedup_key)
    VALUES (NEW.user_id, 'IMMEDIATE', NEW.id, 'n:' || NEW.id::text)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END
$f$;
DELETE FROM _prisma_migrations WHERE migration_name = '20261206100000_fase45_lembretes_push';
COMMIT;
