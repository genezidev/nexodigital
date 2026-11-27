-- Fase 4, entrega 1 (spec 0005, D-0030): preferencias de aviso por e-mail, fila de e-mail e avisos agendados.
-- Camadas: GRANT minimo, RLS forcada (preferencia: so a propria pessoa; fila: so o sistema), gatilho que cria a fila
-- junto do aviso (mesma transacao, sem disparo duplicado por chave unica) e CHECKs de formato.
-- Reversao: prisma/rollback/20261128100000_fase4_email_e_agendador.down.sql

-- Preferencias da PROPRIA pessoa. Sem linha = padrao (imediato ligado, resumo diario ligado).
CREATE TABLE "notification_preferences" (
    "user_id" UUID NOT NULL,
    "email_immediate" BOOLEAN NOT NULL DEFAULT true,
    "email_digest" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("user_id")
);
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

GRANT SELECT, INSERT, UPDATE ON notification_preferences TO nexo_app;
ALTER TABLE notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_preferences FORCE ROW LEVEL SECURITY;
CREATE POLICY notification_preferences_own ON notification_preferences FOR ALL TO nexo_app
  USING (user_id = app_user_id() OR app_is_system()) WITH CHECK (user_id = app_user_id());

-- Avisos agendados (lembretes) nao se repetem: chave unica por pessoa quando ha chave.
ALTER TABLE "notifications" ADD COLUMN "dedup_key" TEXT;
CREATE UNIQUE INDEX "notifications_dedup_key_idx" ON "notifications"("user_id", "dedup_key") WHERE "dedup_key" IS NOT NULL;
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_dedup_key_check" CHECK ("dedup_key" IS NULL OR char_length("dedup_key") BETWEEN 1 AND 120);

-- Tipos novos: lembrete de cobranca (vence logo / vencida).
ALTER TABLE notifications DROP CONSTRAINT notifications_values_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_values_check CHECK (
  "type" IN ('CONTENT_SENT_FOR_APPROVAL', 'CONTENT_APPROVED', 'CONTENT_CHANGES_REQUESTED', 'COMMENT_ADDED',
             'SCRIPT_SENT', 'SCRIPT_AWAITING_APPROVAL', 'RECORDING_SUBMITTED', 'RECORDING_RERECORD_REQUESTED', 'INVITATION_ACCEPTED',
             'INVOICE_ISSUED', 'PAYMENT_RECORDED', 'REPORT_PUBLISHED', 'CONTRACT_SHARED',
             'INVOICE_DUE_SOON', 'INVOICE_OVERDUE')
  AND char_length(btrim("title")) BETWEEN 1 AND 160
  AND ("detail" IS NULL OR char_length("detail") <= 200)
  AND char_length("client_name") BETWEEN 1 AND 120
  AND char_length("href") BETWEEN 2 AND 300
  AND "href" ~ '^/[A-Za-z0-9/_?=&.%-]*$' AND "href" !~ '^//');

-- Fila de e-mail. Uma linha por e-mail a enviar; so o sistema le e muda (a pessoa nunca a toca).
--   IMMEDIATE: um e-mail por aviso importante (cobranca emitida, relatorio publicado); `notification_id` aponta o aviso.
--   DIGEST   : o resumo diario da pessoa; a chave inclui a data, entao repetir a tarefa no dia nao duplica.
CREATE TABLE "email_outbox" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "notification_id" UUID,
    "dedup_key" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "next_attempt_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_outbox_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "email_outbox_user_id_dedup_key_key" ON "email_outbox"("user_id", "dedup_key");
CREATE INDEX "email_outbox_pending_idx" ON "email_outbox"("next_attempt_at") WHERE "status" = 'PENDING';
ALTER TABLE "email_outbox" ADD CONSTRAINT "email_outbox_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "email_outbox" ADD CONSTRAINT "email_outbox_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notifications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "email_outbox" ADD CONSTRAINT "email_outbox_values_check" CHECK (
  "kind" IN ('IMMEDIATE', 'DIGEST')
  AND "status" IN ('PENDING', 'SENT', 'FAILED', 'SKIPPED')
  AND "attempts" BETWEEN 0 AND 10
  AND char_length("dedup_key") BETWEEN 1 AND 120
  AND ("last_error" IS NULL OR char_length("last_error") <= 120)
  AND ("kind" <> 'IMMEDIATE' OR "notification_id" IS NOT NULL));

GRANT SELECT, INSERT ON email_outbox TO nexo_app;
GRANT UPDATE (status, attempts, last_error, next_attempt_at, sent_at) ON email_outbox TO nexo_app;
ALTER TABLE email_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY email_outbox_system ON email_outbox FOR ALL TO nexo_app USING (app_is_system()) WITH CHECK (app_is_system());

-- Gatilho: ao nascer um aviso IMPORTANTE, entra na fila um e-mail imediato, se a pessoa nao desligou. Roda como dono
-- (a transacao do cliente nao tem permissao na fila), na MESMA transacao do aviso: se o aviso desfaz, a fila desfaz.
CREATE FUNCTION notifications_enqueue_email() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.type IN ('INVOICE_ISSUED', 'REPORT_PUBLISHED')
     AND COALESCE((SELECT p.email_immediate FROM notification_preferences p WHERE p.user_id = NEW.user_id), true) THEN
    INSERT INTO email_outbox (user_id, kind, notification_id, dedup_key)
    VALUES (NEW.user_id, 'IMMEDIATE', NEW.id, 'n:' || NEW.id::text)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER notifications_enqueue_email AFTER INSERT ON notifications
  FOR EACH ROW EXECUTE FUNCTION notifications_enqueue_email();
ALTER TABLE notifications ENABLE ALWAYS TRIGGER notifications_enqueue_email;

-- Leituras do SISTEMA sobre avisos (a RLS de `notifications` e por pessoa; o envio de e-mail roda como sistema, sem
-- pessoa). Em vez de abrir a tabela inteira ao sistema, tres funcoes estreitas, so para o escopo de sistema, devolvem o
-- minimo necessario (titulo, nome do cliente e destino; nunca o detalhe).
CREATE FUNCTION outbox_immediate_notification(p_notification_id uuid)
  RETURNS TABLE (title text, client_name text, href text, read_at timestamptz)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT app_is_system() THEN
    RAISE EXCEPTION 'outbox_immediate_notification: so o sistema' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT n.title, n.client_name, n.href, n.read_at FROM notifications n
    WHERE n.id = p_notification_id AND EXISTS (SELECT 1 FROM email_outbox o WHERE o.notification_id = n.id);
END
$$;

CREATE FUNCTION outbox_digest_items(p_user_id uuid, p_limit int)
  RETURNS TABLE (title text, client_name text)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT app_is_system() THEN
    RAISE EXCEPTION 'outbox_digest_items: so o sistema' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT n.title, n.client_name FROM notifications n
    WHERE n.user_id = p_user_id AND n.read_at IS NULL
      AND n.created_at > COALESCE((SELECT max(o.sent_at) FROM email_outbox o WHERE o.user_id = p_user_id AND o.kind = 'DIGEST' AND o.status = 'SENT'), now() - interval '24 hours')
      AND NOT EXISTS (SELECT 1 FROM email_outbox i WHERE i.notification_id = n.id AND i.status IN ('PENDING', 'SENT'))
    ORDER BY n.created_at DESC LIMIT LEAST(GREATEST(p_limit, 1), 500);
END
$$;

-- Enfileira o resumo do dia: uma linha por pessoa com aviso novo (a chave com a data impede repetir no mesmo dia).
CREATE FUNCTION enqueue_daily_digests(p_key text, p_now timestamptz) RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n integer;
BEGIN
  IF NOT app_is_system() THEN
    RAISE EXCEPTION 'enqueue_daily_digests: so o sistema' USING ERRCODE = '42501';
  END IF;
  INSERT INTO email_outbox (user_id, kind, dedup_key)
  SELECT u.id, 'DIGEST', p_key FROM users u
   WHERE NOT (u.banned AND (u.ban_expires IS NULL OR u.ban_expires > p_now))
     AND COALESCE((SELECT p.email_digest FROM notification_preferences p WHERE p.user_id = u.id), true)
     AND EXISTS (
       SELECT 1 FROM notifications n
        WHERE n.user_id = u.id AND n.read_at IS NULL
          AND n.created_at > COALESCE((SELECT max(o.sent_at) FROM email_outbox o WHERE o.user_id = u.id AND o.kind = 'DIGEST' AND o.status = 'SENT'), p_now - interval '24 hours')
          AND NOT EXISTS (SELECT 1 FROM email_outbox i WHERE i.notification_id = n.id AND i.status IN ('PENDING', 'SENT')))
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END
$$;

REVOKE ALL ON FUNCTION outbox_immediate_notification(uuid), outbox_digest_items(uuid, int), enqueue_daily_digests(text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION outbox_immediate_notification(uuid), outbox_digest_items(uuid, int), enqueue_daily_digests(text, timestamptz) TO nexo_app;
