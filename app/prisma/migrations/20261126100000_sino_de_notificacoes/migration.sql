-- Sino de notificacoes (spec 0003, lote 2). Uma linha por PESSOA avisada.
-- Camadas: GRANT minimo (a pessoa so marca como lida), RLS forcada por `app.user_id` (so as proprias linhas), CHECKs do
-- formato, gatilho que recusa aviso para quem nao e do cliente e que so deixa `read_at` mudar (de vazio para preenchido),
-- e uma funcao SECURITY DEFINER que decide QUEM e avisado (so devolve ids, nunca dados de pessoa).
-- Reversao: prisma/rollback/20261126100000_sino_de_notificacoes.down.sql

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "client_name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "detail" TEXT,
    "href" TEXT NOT NULL,
    "entity_type" TEXT,
    "entity_id" TEXT,
    "read_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "notifications_user_id_created_at_idx" ON "notifications"("user_id", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Nao lidas por pessoa (o contador do sino).
CREATE INDEX "notifications_unread_idx" ON "notifications"("user_id") WHERE "read_at" IS NULL;

-- CHECKs: tipo conhecido, textos curtos e destino SEMPRE um caminho interno (nunca http, nunca "//", nunca esquema).
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_values_check" CHECK (
  "type" IN ('CONTENT_SENT_FOR_APPROVAL', 'CONTENT_APPROVED', 'CONTENT_CHANGES_REQUESTED', 'COMMENT_ADDED',
             'SCRIPT_SENT', 'SCRIPT_AWAITING_APPROVAL', 'RECORDING_SUBMITTED', 'RECORDING_RERECORD_REQUESTED', 'INVITATION_ACCEPTED')
  AND char_length(btrim("title")) BETWEEN 1 AND 160
  AND ("detail" IS NULL OR char_length("detail") <= 200)
  AND char_length("client_name") BETWEEN 1 AND 120
  AND char_length("href") BETWEEN 2 AND 300
  AND "href" ~ '^/[A-Za-z0-9/_?=&.%-]*$' AND "href" !~ '^//');

-- Quem e avisado (por cliente e publico). So ids, so dentro do escopo da sessao. O dono da funcao ignora a RLS de
-- `client_members` (superusuario ou BYPASSRLS, como as outras funcoes SECURITY DEFINER; docs/runbook-producao.md).
--   AGENCY           : todo ADMIN e o STAFF atribuido ao cliente (contas ativas e nao bloqueadas)
--   CLIENT_APPROVERS : dono e colaborador com a concessao `content:approve`
--   CLIENT_ALL       : dono e colaboradores ativos
CREATE FUNCTION notification_recipients(p_client_id uuid, p_audience text)
  RETURNS TABLE (user_id uuid)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT (p_client_id = app_client_id() OR app_is_system()) THEN
    RAISE EXCEPTION 'notification_recipients: so o cliente da sessao' USING ERRCODE = '42501';
  END IF;
  IF p_audience = 'AGENCY' THEN
    RETURN QUERY
      SELECT u.id FROM users u WHERE u.role = 'ADMIN' AND NOT (u.banned AND (u.ban_expires IS NULL OR u.ban_expires > now()))
      UNION
      SELECT m.user_id FROM client_members m JOIN users u ON u.id = m.user_id
       WHERE m.client_id = p_client_id AND m.status = 'ACTIVE' AND m.role = 'STAFF'
         AND NOT (u.banned AND (u.ban_expires IS NULL OR u.ban_expires > now()));
  ELSIF p_audience = 'CLIENT_APPROVERS' THEN
    RETURN QUERY
      SELECT m.user_id FROM client_members m JOIN users u ON u.id = m.user_id
       WHERE m.client_id = p_client_id AND m.status = 'ACTIVE'
         AND (m.role = 'CLIENT_OWNER' OR (m.role = 'CLIENT_COLLABORATOR' AND 'content:approve' = ANY (m.permissions)))
         AND NOT (u.banned AND (u.ban_expires IS NULL OR u.ban_expires > now()));
  ELSIF p_audience = 'CLIENT_ALL' THEN
    RETURN QUERY
      SELECT m.user_id FROM client_members m JOIN users u ON u.id = m.user_id
       WHERE m.client_id = p_client_id AND m.status = 'ACTIVE' AND m.role IN ('CLIENT_OWNER', 'CLIENT_COLLABORATOR')
         AND NOT (u.banned AND (u.ban_expires IS NULL OR u.ban_expires > now()));
  ELSE
    RAISE EXCEPTION 'notification_recipients: publico desconhecido' USING ERRCODE = '22023';
  END IF;
END
$$;
REVOKE ALL ON FUNCTION notification_recipients(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION notification_recipients(uuid, text) TO nexo_app;

-- Gatilho: o aviso so vai para quem pertence ao cliente (ou e ADMIN), e depois de criado so `read_at` muda, uma vez.
CREATE FUNCTION notifications_guard() RETURNS trigger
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
  -- UPDATE: so marcar como lido (de vazio para preenchido); nada mais muda.
  IF OLD.read_at IS NOT NULL OR NEW.read_at IS NULL
     OR NEW.id <> OLD.id OR NEW.user_id <> OLD.user_id OR NEW.client_id <> OLD.client_id OR NEW.client_name <> OLD.client_name
     OR NEW.type <> OLD.type OR NEW.title <> OLD.title OR NEW.detail IS DISTINCT FROM OLD.detail OR NEW.href <> OLD.href
     OR NEW.entity_type IS DISTINCT FROM OLD.entity_type OR NEW.entity_id IS DISTINCT FROM OLD.entity_id OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'notifications: so e permitido marcar como lido, uma vez' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER notifications_guard BEFORE INSERT OR UPDATE ON notifications
  FOR EACH ROW EXECUTE FUNCTION notifications_guard();
ALTER TABLE notifications ENABLE ALWAYS TRIGGER notifications_guard;

-- GRANT minimo: ler, criar e atualizar SO a coluna read_at. Sem DELETE (limpeza futura e tarefa de manutencao).
GRANT SELECT, INSERT ON notifications TO nexo_app;
GRANT UPDATE (read_at) ON notifications TO nexo_app;

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications FORCE ROW LEVEL SECURITY;

-- Cada pessoa le e atualiza so as proprias linhas (por `app.user_id`, que o app grava a cada transacao).
CREATE POLICY notifications_select ON notifications FOR SELECT TO nexo_app USING (user_id = app_user_id());
CREATE POLICY notifications_update ON notifications FOR UPDATE TO nexo_app USING (user_id = app_user_id()) WITH CHECK (user_id = app_user_id());
-- Criar: a transacao do cliente (ou do sistema) cria avisos para os destinatarios daquele cliente; o gatilho confere a pessoa.
CREATE POLICY notifications_insert ON notifications FOR INSERT TO nexo_app WITH CHECK (app_in_scope(client_id));
