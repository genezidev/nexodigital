-- Desfaz a fase 5 / spec 0009. Apaga os dados do segundo fator (quem tinha ativado volta a entrar so com a senha)
-- e os avisos de seguranca. Para voltar SO a imagem do app nao e preciso rodar isto.
BEGIN;
DELETE FROM email_outbox WHERE notification_id IN (SELECT id FROM notifications WHERE type = 'SECURITY_ALERT');
DELETE FROM notifications WHERE type = 'SECURITY_ALERT';
ALTER TABLE notifications DROP CONSTRAINT notifications_client_check;
ALTER TABLE notifications ALTER COLUMN client_id SET NOT NULL;
ALTER TABLE notifications DROP CONSTRAINT notifications_values_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_values_check CHECK (
  "type" IN ('CONTENT_SENT_FOR_APPROVAL', 'CONTENT_APPROVED', 'CONTENT_CHANGES_REQUESTED', 'COMMENT_ADDED',
             'SCRIPT_SENT', 'SCRIPT_AWAITING_APPROVAL', 'RECORDING_SUBMITTED', 'RECORDING_RERECORD_REQUESTED', 'INVITATION_ACCEPTED',
             'INVOICE_ISSUED', 'PAYMENT_RECORDED', 'REPORT_PUBLISHED', 'CONTRACT_SHARED',
             'INVOICE_DUE_SOON', 'INVOICE_OVERDUE', 'IMPROVEMENT_SHARED', 'MEETING_SHARED', 'REMINDER', 'APPROVAL_PENDING', 'RECORDING_PENDING', 'MEETING_TOMORROW', 'CYCLE_ENDING')
  AND char_length(btrim("title")) BETWEEN 1 AND 160
  AND ("detail" IS NULL OR char_length("detail") <= 200)
  AND char_length("client_name") BETWEEN 1 AND 120
  AND char_length("href") BETWEEN 2 AND 300
  AND "href" ~ '^/[A-Za-z0-9/_?=&.%-]*$' AND "href" !~ '^//');
CREATE OR REPLACE FUNCTION notifications_guard() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.read_at IS NOT NULL THEN
      RAISE EXCEPTION 'notifications: o aviso nasce nao lido' USING ERRCODE = '42501';
    END IF;
    IF NOT (
      EXISTS (SELECT 1 FROM users u WHERE u.id = NEW.user_id AND u.role = 'ADMIN')
      OR EXISTS (SELECT 1 FROM client_members m WHERE m.client_id = NEW.client_id AND m.user_id = NEW.user_id AND m.status = 'ACTIVE')
    ) THEN
      RAISE EXCEPTION 'notifications: destinatario nao pertence ao cliente' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.read_at IS NOT NULL OR NEW.read_at IS NULL
     OR NEW.id <> OLD.id OR NEW.user_id <> OLD.user_id OR NEW.client_id <> OLD.client_id OR NEW.client_name <> OLD.client_name
     OR NEW.type <> OLD.type OR NEW.title <> OLD.title OR NEW.detail IS DISTINCT FROM OLD.detail OR NEW.href <> OLD.href
     OR NEW.entity_type IS DISTINCT FROM OLD.entity_type OR NEW.entity_id IS DISTINCT FROM OLD.entity_id OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'notifications: so e permitido marcar como lido, uma vez' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
CREATE OR REPLACE FUNCTION accounts_password_changed() RETURNS trigger
  LANGUAGE plpgsql SET search_path = public, pg_temp
  AS $$
BEGIN
  UPDATE users SET must_change_password = false, temp_password_expires_at = NULL
   WHERE id = NEW.user_id AND (must_change_password OR temp_password_expires_at IS NOT NULL);
  RETURN NULL;
END
$$;
DROP TABLE two_factor;
ALTER TABLE users DROP COLUMN two_factor_enabled;
DELETE FROM _prisma_migrations WHERE migration_name = '20261210100000_fase5_segundo_fator';
COMMIT;
