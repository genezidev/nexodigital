-- Fase 5, spec 0009: segundo fator de login do administrador (codigo de aplicativo autenticador).
-- Reversao: prisma/rollback/20261210100000_fase5_segundo_fator.down.sql

-- 1) Dados do segundo fator. Segredo e codigos de recuperacao chegam CIFRADOS pelo Better Auth (chave fora do banco).
--    Mesma protecao das outras tabelas de login (sessions, accounts): GRANT ao papel do app, sem RLS (o Better Auth le
--    antes de existir contexto de pessoa).
ALTER TABLE users ADD COLUMN two_factor_enabled boolean NOT NULL DEFAULT false;

CREATE TABLE two_factor (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  secret text NOT NULL,
  backup_codes text NOT NULL,
  verified boolean NOT NULL DEFAULT true,
  failed_verification_count integer NOT NULL DEFAULT 0,
  locked_until timestamptz(3),
  CONSTRAINT two_factor_pkey PRIMARY KEY (id),
  CONSTRAINT two_factor_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX two_factor_user_id_key ON two_factor (user_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON two_factor TO nexo_app;

-- 2) Qualquer troca de senha derruba tambem o que estava pendente em nome da pessoa: aparelhos confiaveis, pedidos de
--    codigo em aberto e links de redefinicao (todos guardados em verifications com value = id da pessoa).
CREATE OR REPLACE FUNCTION accounts_password_changed() RETURNS trigger
  LANGUAGE plpgsql SET search_path = public, pg_temp
  AS $$
BEGIN
  UPDATE users SET must_change_password = false, temp_password_expires_at = NULL
   WHERE id = NEW.user_id AND (must_change_password OR temp_password_expires_at IS NOT NULL);
  DELETE FROM verifications WHERE value = NEW.user_id::text;
  RETURN NULL;
END
$$;

-- 3) Aviso de seguranca no sino: nao pertence a um cliente. So esse tipo fica sem cliente, so para ADMIN e so criado pelo
--    sistema.
ALTER TABLE notifications ALTER COLUMN client_id DROP NOT NULL;
ALTER TABLE notifications ADD CONSTRAINT notifications_client_check CHECK ((client_id IS NULL) = (type = 'SECURITY_ALERT'));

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

CREATE OR REPLACE FUNCTION notifications_guard() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.read_at IS NOT NULL THEN
      RAISE EXCEPTION 'notifications: o aviso nasce nao lido' USING ERRCODE = '42501';
    END IF;
    IF NEW.client_id IS NULL THEN
      IF NOT (app_is_system() AND EXISTS (SELECT 1 FROM users u WHERE u.id = NEW.user_id AND u.role = 'ADMIN')) THEN
        RAISE EXCEPTION 'notifications: aviso sem cliente so do sistema para ADMIN' USING ERRCODE = '42501';
      END IF;
    ELSIF NOT (
      EXISTS (SELECT 1 FROM users u WHERE u.id = NEW.user_id AND u.role = 'ADMIN')
      OR EXISTS (SELECT 1 FROM client_members m WHERE m.client_id = NEW.client_id AND m.user_id = NEW.user_id AND m.status = 'ACTIVE')
    ) THEN
      RAISE EXCEPTION 'notifications: destinatario nao pertence ao cliente' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  -- UPDATE: so marcar como lido (de vazio para preenchido); nada mais muda.
  IF OLD.read_at IS NOT NULL OR NEW.read_at IS NULL
     OR NEW.id <> OLD.id OR NEW.user_id <> OLD.user_id OR NEW.client_id IS DISTINCT FROM OLD.client_id OR NEW.client_name <> OLD.client_name
     OR NEW.type <> OLD.type OR NEW.title <> OLD.title OR NEW.detail IS DISTINCT FROM OLD.detail OR NEW.href <> OLD.href
     OR NEW.entity_type IS DISTINCT FROM OLD.entity_type OR NEW.entity_id IS DISTINCT FROM OLD.entity_id OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'notifications: so e permitido marcar como lido, uma vez' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
