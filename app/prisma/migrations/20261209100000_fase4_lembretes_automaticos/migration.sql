-- Fase 4, spec 0008: lembretes automaticos restantes (aprovacao parada, gravacao pendente, reuniao amanha, ciclo perto do fim).
-- Reversao: prisma/rollback/20261209100000_fase4_lembretes_automaticos.down.sql

-- Desde quando o item esta na situacao atual. Quem decide e o gatilho (o valor enviado pelo app e ignorado). Linhas antigas
-- ficam vazias e valem pela ultima alteracao. O nome do gatilho o faz rodar DEPOIS dos guardas, que continuam recusando o
-- cliente que tente mexer em outra coluna.
ALTER TABLE contents ADD COLUMN status_since timestamptz(3);
ALTER TABLE scripts ADD COLUMN status_since timestamptz(3);

CREATE FUNCTION contents_status_since() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status OR NEW.visibility IS DISTINCT FROM OLD.visibility THEN
    NEW.status_since := now();
  ELSE
    NEW.status_since := OLD.status_since;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER contents_status_since BEFORE INSERT OR UPDATE ON contents FOR EACH ROW EXECUTE FUNCTION contents_status_since();
ALTER TABLE contents ENABLE ALWAYS TRIGGER contents_status_since;

CREATE FUNCTION scripts_status_since() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    NEW.status_since := now();
  ELSE
    NEW.status_since := OLD.status_since;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER scripts_status_since BEFORE INSERT OR UPDATE ON scripts FOR EACH ROW EXECUTE FUNCTION scripts_status_since();
ALTER TABLE scripts ENABLE ALWAYS TRIGGER scripts_status_since;

-- Controle de repeticao dos lembretes. So o sistema le e escreve. Sem dado de pessoa nem de cliente: so o id do item.
CREATE TABLE item_followups (
  kind text NOT NULL,
  entity_id uuid NOT NULL,
  since timestamptz(3) NOT NULL,
  sent integer NOT NULL,
  last_on date NOT NULL,
  CONSTRAINT item_followups_pkey PRIMARY KEY (kind, entity_id),
  CONSTRAINT item_followups_values_check CHECK (kind IN ('APPROVAL_CLIENT', 'APPROVAL_AGENCY', 'RECORDING') AND sent BETWEEN 1 AND 3)
);
GRANT SELECT, INSERT, UPDATE ON item_followups TO nexo_app;
ALTER TABLE item_followups ENABLE ROW LEVEL SECURITY;
ALTER TABLE item_followups FORCE ROW LEVEL SECURITY;
CREATE POLICY item_followups_system ON item_followups FOR ALL TO nexo_app USING (app_is_system()) WITH CHECK (app_is_system());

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
