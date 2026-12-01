-- Fase 4, entrega 5: reunioes (spec 0005, P4, D-0030). Agenda (data, hora, fuso, participantes, link, pauta), ata, decisoes e tarefas
-- com responsavel e prazo. O cliente so ve a reuniao COMPARTILHADA e nao cancelada, as decisoes dela e as tarefas que sao DELE
-- (RLS). So o ADMIN compartilha. Reuniao realizada e compartilhada tem o texto congelado. Decisao so se acrescenta. Sem DELETE.
-- Reversao: prisma/rollback/20261202100000_fase4_reunioes.down.sql

CREATE TABLE "meetings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "client_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "timezone" TEXT NOT NULL,
    "duration_minutes" INTEGER,
    "link" TEXT,
    "agenda" TEXT,
    "minutes" TEXT,
    "participants" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'AGENDADA',
    "visibility" TEXT NOT NULL DEFAULT 'INTERNO',
    "held_at" TIMESTAMPTZ(3),
    "created_by_id" UUID NOT NULL,
    "updated_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "meetings_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "meetings_client_id_id_key" ON "meetings"("client_id", "id");
CREATE INDEX "meetings_client_id_starts_at_idx" ON "meetings"("client_id", "starts_at" DESC);
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_values_check" CHECK (
  "status" IN ('AGENDADA', 'REALIZADA', 'CANCELADA')
  AND "visibility" IN ('INTERNO', 'COMPARTILHADO')
  AND char_length(btrim("title")) BETWEEN 1 AND 160
  AND char_length("timezone") BETWEEN 3 AND 64
  AND ("duration_minutes" IS NULL OR "duration_minutes" BETWEEN 5 AND 720)
  AND ("link" IS NULL OR ("link" ~ '^https://[^[:space:]]+$' AND char_length("link") <= 500))
  AND ("agenda" IS NULL OR char_length(btrim("agenda")) BETWEEN 1 AND 3000)
  AND ("minutes" IS NULL OR char_length(btrim("minutes")) BETWEEN 1 AND 6000)
  AND cardinality("participants") <= 20
  -- ata so existe em reuniao realizada; realizada <=> tem data de realizacao
  AND ("minutes" IS NULL OR "status" = 'REALIZADA')
  AND (("status" = 'REALIZADA') = ("held_at" IS NOT NULL)));

CREATE TABLE "meeting_decisions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "client_id" UUID NOT NULL,
    "meeting_id" UUID NOT NULL,
    "text" TEXT NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "meeting_decisions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "meeting_decisions_client_id_meeting_id_idx" ON "meeting_decisions"("client_id", "meeting_id");
ALTER TABLE "meeting_decisions" ADD CONSTRAINT "meeting_decisions_client_id_meeting_id_fkey" FOREIGN KEY ("client_id", "meeting_id") REFERENCES "meetings"("client_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "meeting_decisions" ADD CONSTRAINT "meeting_decisions_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "meeting_decisions" ADD CONSTRAINT "meeting_decisions_values_check" CHECK (char_length(btrim("text")) BETWEEN 1 AND 600);

CREATE TABLE "meeting_tasks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "client_id" UUID NOT NULL,
    "meeting_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "owner_side" TEXT NOT NULL,
    "owner_name" TEXT,
    "due_on" DATE,
    "status" TEXT NOT NULL DEFAULT 'ABERTA',
    "completed_at" TIMESTAMPTZ(3),
    "created_by_id" UUID NOT NULL,
    "updated_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "meeting_tasks_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "meeting_tasks_client_id_id_key" ON "meeting_tasks"("client_id", "id");
CREATE INDEX "meeting_tasks_client_id_meeting_id_idx" ON "meeting_tasks"("client_id", "meeting_id");
CREATE INDEX "meeting_tasks_client_id_status_due_on_idx" ON "meeting_tasks"("client_id", "status", "due_on");
ALTER TABLE "meeting_tasks" ADD CONSTRAINT "meeting_tasks_client_id_meeting_id_fkey" FOREIGN KEY ("client_id", "meeting_id") REFERENCES "meetings"("client_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "meeting_tasks" ADD CONSTRAINT "meeting_tasks_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "meeting_tasks" ADD CONSTRAINT "meeting_tasks_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "meeting_tasks" ADD CONSTRAINT "meeting_tasks_values_check" CHECK (
  "owner_side" IN ('AGENCIA', 'CLIENTE')
  AND "status" IN ('ABERTA', 'CONCLUIDA')
  AND char_length(btrim("title")) BETWEEN 1 AND 200
  AND ("owner_name" IS NULL OR char_length(btrim("owner_name")) BETWEEN 1 AND 120)
  AND (("status" = 'CONCLUIDA') = ("completed_at" IS NOT NULL)));

-- Gatilho das reunioes. Criacao: nasce agendada e interna. Depois: cliente e autoria nao mudam; status segue a maquina
-- (REALIZADA e final; CANCELADA so volta a AGENDADA); so o ADMIN (ou o sistema) compartilha; reuniao realizada E compartilhada tem o
-- texto congelado (o que o cliente viu nao muda por baixo; para corrigir, a agencia deixa de compartilhar).
CREATE FUNCTION meetings_guard() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'AGENDADA' OR NEW.visibility <> 'INTERNO' OR NEW.minutes IS NOT NULL THEN
      RAISE EXCEPTION 'meetings: a reuniao nasce agendada, interna e sem ata' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.id <> OLD.id OR NEW.client_id <> OLD.client_id OR NEW.created_by_id <> OLD.created_by_id OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'meetings: cliente e autoria nao mudam' USING ERRCODE = '42501';
  END IF;
  IF NEW.status <> OLD.status AND NOT (
       (OLD.status = 'AGENDADA'  AND NEW.status IN ('REALIZADA', 'CANCELADA'))
    OR (OLD.status = 'CANCELADA' AND NEW.status = 'AGENDADA')) THEN
    RAISE EXCEPTION 'meetings: transicao de status nao permitida (% para %)', OLD.status, NEW.status USING ERRCODE = '42501';
  END IF;
  IF NEW.visibility = 'COMPARTILHADO' AND OLD.visibility <> 'COMPARTILHADO' AND NOT (app_audience() = 'admin' OR app_is_system()) THEN
    RAISE EXCEPTION 'meetings: so o administrador compartilha com o cliente' USING ERRCODE = '42501';
  END IF;
  IF OLD.status = 'REALIZADA' AND OLD.visibility = 'COMPARTILHADO' AND NEW.visibility = 'COMPARTILHADO' AND (
       NEW.title <> OLD.title OR NEW.starts_at <> OLD.starts_at OR NEW.timezone <> OLD.timezone
    OR NEW.duration_minutes IS DISTINCT FROM OLD.duration_minutes OR NEW.link IS DISTINCT FROM OLD.link
    OR NEW.agenda IS DISTINCT FROM OLD.agenda OR NEW.minutes IS DISTINCT FROM OLD.minutes
    OR NEW.participants <> OLD.participants OR NEW.held_at IS DISTINCT FROM OLD.held_at) THEN
    RAISE EXCEPTION 'meetings: reuniao realizada e compartilhada nao muda; deixe de compartilhar para corrigir' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER meetings_guard BEFORE INSERT OR UPDATE ON meetings FOR EACH ROW EXECUTE FUNCTION meetings_guard();
ALTER TABLE meetings ENABLE ALWAYS TRIGGER meetings_guard;

-- Decisao: so se acrescenta (sem UPDATE e sem DELETE) e so em reuniao realizada.
CREATE FUNCTION meeting_decisions_guard() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM meetings m WHERE m.client_id = NEW.client_id AND m.id = NEW.meeting_id AND m.status = 'REALIZADA') THEN
    RAISE EXCEPTION 'meeting_decisions: decisao so em reuniao realizada' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER meeting_decisions_guard BEFORE INSERT ON meeting_decisions FOR EACH ROW EXECUTE FUNCTION meeting_decisions_guard();
ALTER TABLE meeting_decisions ENABLE ALWAYS TRIGGER meeting_decisions_guard;

-- Tarefa: nao em reuniao cancelada; lado, titulo e reuniao nao mudam; so o prazo e a situacao (aberta <-> concluida) mudam.
CREATE FUNCTION meeting_tasks_guard() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'ABERTA' THEN
      RAISE EXCEPTION 'meeting_tasks: a tarefa nasce aberta' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM meetings m WHERE m.client_id = NEW.client_id AND m.id = NEW.meeting_id AND m.status = 'CANCELADA') THEN
      RAISE EXCEPTION 'meeting_tasks: reuniao cancelada nao recebe tarefa' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.id <> OLD.id OR NEW.client_id <> OLD.client_id OR NEW.meeting_id <> OLD.meeting_id OR NEW.title <> OLD.title
     OR NEW.owner_side <> OLD.owner_side OR NEW.owner_name IS DISTINCT FROM OLD.owner_name OR NEW.created_by_id <> OLD.created_by_id THEN
    RAISE EXCEPTION 'meeting_tasks: titulo, responsavel e reuniao nao mudam' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER meeting_tasks_guard BEFORE INSERT OR UPDATE ON meeting_tasks FOR EACH ROW EXECUTE FUNCTION meeting_tasks_guard();
ALTER TABLE meeting_tasks ENABLE ALWAYS TRIGGER meeting_tasks_guard;

GRANT SELECT, INSERT ON meetings, meeting_decisions, meeting_tasks TO nexo_app;
GRANT UPDATE ("title", "starts_at", "timezone", "duration_minutes", "link", "agenda", "minutes", "participants", "status", "visibility", "held_at", "updated_by_id", "updated_at") ON meetings TO nexo_app;
GRANT UPDATE ("due_on", "status", "completed_at", "updated_by_id", "updated_at") ON meeting_tasks TO nexo_app;

ALTER TABLE meetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE meetings FORCE ROW LEVEL SECURITY;
ALTER TABLE meeting_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE meeting_decisions FORCE ROW LEVEL SECURITY;
ALTER TABLE meeting_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE meeting_tasks FORCE ROW LEVEL SECURITY;

-- A agencia le e escreve tudo do cliente; o cliente (dono e colaborador) so le a reuniao COMPARTILHADA e nao cancelada.
CREATE POLICY meetings_select ON meetings FOR SELECT TO nexo_app
  USING (app_in_scope(client_id) AND (app_is_agency() OR app_is_system() OR (visibility = 'COMPARTILHADO' AND status <> 'CANCELADA')));
CREATE POLICY meetings_insert ON meetings FOR INSERT TO nexo_app WITH CHECK (app_in_scope(client_id) AND (app_is_agency() OR app_is_system()));
CREATE POLICY meetings_update ON meetings FOR UPDATE TO nexo_app USING (app_in_scope(client_id) AND (app_is_agency() OR app_is_system())) WITH CHECK (app_in_scope(client_id) AND (app_is_agency() OR app_is_system()));
-- Decisoes: aparecem para quem enxerga a reuniao (a politica da tabela-mae vale dentro do EXISTS).
CREATE POLICY meeting_decisions_select ON meeting_decisions FOR SELECT TO nexo_app
  USING (app_in_scope(client_id) AND EXISTS (SELECT 1 FROM meetings m WHERE m.client_id = meeting_decisions.client_id AND m.id = meeting_decisions.meeting_id));
CREATE POLICY meeting_decisions_insert ON meeting_decisions FOR INSERT TO nexo_app WITH CHECK (app_in_scope(client_id) AND (app_is_agency() OR app_is_system()));
-- Tarefas: a agencia ve todas; o cliente so as DELE (lado CLIENTE), de reuniao que ele enxerga.
CREATE POLICY meeting_tasks_select ON meeting_tasks FOR SELECT TO nexo_app
  USING (app_in_scope(client_id)
    AND (app_is_agency() OR app_is_system() OR owner_side = 'CLIENTE')
    AND EXISTS (SELECT 1 FROM meetings m WHERE m.client_id = meeting_tasks.client_id AND m.id = meeting_tasks.meeting_id));
CREATE POLICY meeting_tasks_insert ON meeting_tasks FOR INSERT TO nexo_app WITH CHECK (app_in_scope(client_id) AND (app_is_agency() OR app_is_system()));
CREATE POLICY meeting_tasks_update ON meeting_tasks FOR UPDATE TO nexo_app USING (app_in_scope(client_id) AND (app_is_agency() OR app_is_system())) WITH CHECK (app_in_scope(client_id) AND (app_is_agency() OR app_is_system()));

-- Aviso no sino quando uma reuniao compartilhada chega ao cliente.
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
