-- Fase 4.5, lote E parte 2 (spec 0006): lembretes agendados pela agencia e push no aparelho.
-- Camadas: GRANT minimo, RLS forcada (lembrete: agencia do cliente e sistema; inscricao: a propria pessoa e o sistema; fila: so o
-- sistema), gatilhos ENABLE ALWAYS. A exclusao definitiva continua funcionando: tudo aqui sai em cascata das linhas que ela apaga.
-- Reversao: prisma/rollback/20261206100000_fase45_lembretes_push.down.sql

-- ---------- 1) Lembretes ----------
CREATE TABLE "scheduled_reminders" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "client_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT,
    "target" TEXT NOT NULL,
    "audience" TEXT NOT NULL,
    "repeat" TEXT NOT NULL,
    "timezone" TEXT NOT NULL,
    "local_time" TEXT NOT NULL,
    "anchor_day" INTEGER NOT NULL,
    "next_run_at" TIMESTAMPTZ(3),
    "status" TEXT NOT NULL DEFAULT 'AGENDADO',
    "last_sent_at" TIMESTAMPTZ(3),
    "sent_count" INTEGER NOT NULL DEFAULT 0,
    "last_recipients" INTEGER,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "scheduled_reminders_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "scheduled_reminders_client_id_next_run_at_idx" ON "scheduled_reminders"("client_id", "next_run_at");
CREATE INDEX "scheduled_reminders_due_idx" ON "scheduled_reminders"("next_run_at") WHERE "status" = 'AGENDADO';
ALTER TABLE "scheduled_reminders" ADD CONSTRAINT "scheduled_reminders_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "scheduled_reminders" ADD CONSTRAINT "scheduled_reminders_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "scheduled_reminders" ADD CONSTRAINT "scheduled_reminders_values_check" CHECK (
  char_length(btrim("title")) BETWEEN 1 AND 120
  AND ("message" IS NULL OR char_length(btrim("message")) BETWEEN 1 AND 200)
  AND "target" IN ('INICIO', 'APROVACOES', 'ROTEIROS', 'CALENDARIO', 'REUNIOES', 'FINANCEIRO')
  AND "audience" IN ('CLIENT_ALL', 'CLIENT_OWNERS')
  -- dinheiro so para o responsavel (D-0029)
  AND ("target" <> 'FINANCEIRO' OR "audience" = 'CLIENT_OWNERS')
  AND "repeat" IN ('NENHUMA', 'SEMANAL', 'MENSAL')
  AND char_length("timezone") BETWEEN 3 AND 64
  AND "local_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
  AND "anchor_day" BETWEEN 1 AND 31
  AND "status" IN ('AGENDADO', 'CONCLUIDO', 'CANCELADO')
  AND (("status" = 'AGENDADO') = ("next_run_at" IS NOT NULL))
  AND "sent_count" >= 0);

CREATE FUNCTION scheduled_reminders_guard() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'AGENDADO' OR NEW.sent_count <> 0 OR NEW.last_sent_at IS NOT NULL THEN
      RAISE EXCEPTION 'scheduled_reminders: o lembrete nasce agendado e nunca enviado' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status <> 'AGENDADO' AND NEW.status <> OLD.status THEN
    RAISE EXCEPTION 'scheduled_reminders: lembrete encerrado nao volta' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER scheduled_reminders_guard BEFORE INSERT OR UPDATE ON scheduled_reminders FOR EACH ROW EXECUTE FUNCTION scheduled_reminders_guard();
ALTER TABLE scheduled_reminders ENABLE ALWAYS TRIGGER scheduled_reminders_guard;

REVOKE ALL ON scheduled_reminders FROM nexo_app;
GRANT SELECT, INSERT ON scheduled_reminders TO nexo_app;
GRANT UPDATE ("status", "next_run_at", "last_sent_at", "sent_count", "last_recipients", "updated_at") ON scheduled_reminders TO nexo_app;
ALTER TABLE scheduled_reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE scheduled_reminders FORCE ROW LEVEL SECURITY;
CREATE POLICY scheduled_reminders_agency ON scheduled_reminders FOR ALL TO nexo_app
  USING (app_in_scope(client_id) AND (app_is_agency() OR app_is_system()))
  WITH CHECK (app_in_scope(client_id) AND (app_is_agency() OR app_is_system()));

-- ---------- 2) Inscricoes de push (uma por aparelho, presa a SESSAO: sair, encerrar sessoes e bloquear desligam o aparelho) ----------
CREATE TABLE "push_subscriptions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "push_subscriptions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "push_subscriptions_endpoint_key" ON "push_subscriptions"("endpoint");
CREATE INDEX "push_subscriptions_user_id_idx" ON "push_subscriptions"("user_id");
CREATE INDEX "push_subscriptions_session_id_idx" ON "push_subscriptions"("session_id");
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- Os mesmos servicos aceitos pelo app (domain/push-endpoint.ts): o servidor nunca chama endereco arbitrario.
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_values_check" CHECK (
  char_length("endpoint") BETWEEN 20 AND 1000
  AND "endpoint" ~ '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)+notify\.windows\.com)/[^[:space:]]*$'
  AND "p256dh" ~ '^[A-Za-z0-9_-]{80,100}$'
  AND "auth" ~ '^[A-Za-z0-9_-]{16,32}$');

REVOKE ALL ON push_subscriptions FROM nexo_app;
GRANT SELECT, DELETE ON push_subscriptions TO nexo_app;
ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE push_subscriptions FORCE ROW LEVEL SECURITY;
CREATE POLICY push_subscriptions_select ON push_subscriptions FOR SELECT TO nexo_app USING (user_id = app_user_id() OR app_is_system());
CREATE POLICY push_subscriptions_delete ON push_subscriptions FOR DELETE TO nexo_app USING (user_id = app_user_id() OR app_is_system());

-- Unica porta para inscrever: o aparelho passa a ser da pessoa e da sessao atuais (se era de outra conta, deixa de ser).
-- Sessao de suporte nao inscreve. No maximo 10 aparelhos por pessoa (sai o mais antigo).
CREATE FUNCTION push_subscribe(p_endpoint text, p_p256dh text, p_auth text, p_session_token text) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  me uuid := app_user_id();
  sess uuid;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'push_subscribe: sem pessoa' USING ERRCODE = '42501';
  END IF;
  SELECT id INTO sess FROM sessions WHERE token = p_session_token AND user_id = me AND impersonated_by IS NULL;
  IF sess IS NULL THEN
    RAISE EXCEPTION 'push_subscribe: sessao invalida' USING ERRCODE = '42501';
  END IF;
  DELETE FROM push_subscriptions WHERE endpoint = p_endpoint;
  DELETE FROM push_subscriptions WHERE id IN (
    SELECT id FROM push_subscriptions WHERE user_id = me ORDER BY created_at DESC, id OFFSET 9);
  INSERT INTO push_subscriptions (user_id, session_id, endpoint, p256dh, auth) VALUES (me, sess, p_endpoint, p_p256dh, p_auth);
END
$$;

-- ---------- 3) Fila de push: uma linha por aviso de quem tem aparelho inscrito ----------
CREATE TABLE "push_outbox" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "notification_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "push_outbox_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "push_outbox_notification_id_key" ON "push_outbox"("notification_id");
CREATE INDEX "push_outbox_pending_idx" ON "push_outbox"("next_attempt_at") WHERE "status" = 'PENDING';
ALTER TABLE "push_outbox" ADD CONSTRAINT "push_outbox_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "push_outbox" ADD CONSTRAINT "push_outbox_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "push_outbox" ADD CONSTRAINT "push_outbox_values_check" CHECK ("status" IN ('PENDING', 'SENT', 'FAILED', 'SKIPPED') AND "attempts" BETWEEN 0 AND 10);

REVOKE ALL ON push_outbox FROM nexo_app;
GRANT SELECT ON push_outbox TO nexo_app;
GRANT UPDATE (status, attempts, next_attempt_at, sent_at) ON push_outbox TO nexo_app;
ALTER TABLE push_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE push_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY push_outbox_system ON push_outbox FOR ALL TO nexo_app USING (app_is_system()) WITH CHECK (app_is_system());

CREATE FUNCTION notifications_enqueue_push() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM push_subscriptions s WHERE s.user_id = NEW.user_id) THEN
    INSERT INTO push_outbox (user_id, notification_id) VALUES (NEW.user_id, NEW.id) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER notifications_enqueue_push AFTER INSERT ON notifications FOR EACH ROW EXECUTE FUNCTION notifications_enqueue_push();
ALTER TABLE notifications ENABLE ALWAYS TRIGGER notifications_enqueue_push;

-- O envio roda como sistema (sem pessoa): leitura estreita do aviso que esta na fila.
CREATE FUNCTION push_item(p_notification_id uuid)
  RETURNS TABLE (type text, title text, client_name text, detail text, href text, read_at timestamptz)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT app_is_system() THEN
    RAISE EXCEPTION 'push_item: so o sistema' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT n.type, n.title, n.client_name, CASE WHEN n.type = 'REMINDER' THEN n.detail END, n.href, n.read_at
    FROM notifications n WHERE n.id = p_notification_id AND EXISTS (SELECT 1 FROM push_outbox o WHERE o.notification_id = n.id);
END
$$;

REVOKE ALL ON FUNCTION push_subscribe(text, text, text, text), push_item(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION push_subscribe(text, text, text, text), push_item(uuid) TO nexo_app;

-- ---------- 4) Tipo novo de aviso, que tambem sai por e-mail imediato ----------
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

CREATE OR REPLACE FUNCTION notifications_enqueue_email() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.type IN ('INVOICE_ISSUED', 'REPORT_PUBLISHED', 'REMINDER')
     AND COALESCE((SELECT p.email_immediate FROM notification_preferences p WHERE p.user_id = NEW.user_id), true) THEN
    INSERT INTO email_outbox (user_id, kind, notification_id, dedup_key)
    VALUES (NEW.user_id, 'IMMEDIATE', NEW.id, 'n:' || NEW.id::text)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END
$$;
