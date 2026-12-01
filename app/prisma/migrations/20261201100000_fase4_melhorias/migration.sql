-- Fase 4, entrega 4: melhorias (spec 0005, P3, D-0030). Registro do que a agencia fez alem (ou dentro) do plano: categoria
-- (contratado, bonus, adicional), beneficio ESPERADO e OBSERVADO em campos separados, status individual (nada e marcado como
-- concluido por padrao), evidencias por link e visibilidade. O cliente so ve a melhoria COMPARTILHADA e CONCLUIDA (RLS), e so o
-- ADMIN compartilha. Melhoria nao e peca: nao entra na cota do plano. Sem DELETE (cancelar e um status).
-- Reversao: prisma/rollback/20261201100000_fase4_melhorias.down.sql

CREATE TABLE "improvements" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "client_id" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "expected_benefit" TEXT,
    "observed_benefit" TEXT,
    "occurred_on" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PLANEJADA',
    "visibility" TEXT NOT NULL DEFAULT 'INTERNO',
    "completed_at" TIMESTAMPTZ(3),
    "created_by_id" UUID NOT NULL,
    "updated_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "improvements_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "improvements_client_id_id_key" ON "improvements"("client_id", "id");
CREATE INDEX "improvements_client_id_occurred_on_idx" ON "improvements"("client_id", "occurred_on" DESC);
ALTER TABLE "improvements" ADD CONSTRAINT "improvements_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "improvements" ADD CONSTRAINT "improvements_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "improvements" ADD CONSTRAINT "improvements_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "improvements" ADD CONSTRAINT "improvements_values_check" CHECK (
  "category" IN ('CONTRATADO', 'BONUS', 'ADICIONAL')
  AND "status" IN ('PLANEJADA', 'EM_ANDAMENTO', 'CONCLUIDA', 'CANCELADA')
  AND "visibility" IN ('INTERNO', 'COMPARTILHADO')
  AND char_length(btrim("title")) BETWEEN 1 AND 160
  AND char_length(btrim("description")) BETWEEN 1 AND 2000
  AND ("expected_benefit" IS NULL OR char_length(btrim("expected_benefit")) BETWEEN 1 AND 1000)
  AND ("observed_benefit" IS NULL OR char_length(btrim("observed_benefit")) BETWEEN 1 AND 1000)
  -- beneficio OBSERVADO so existe em melhoria concluida (esperado e observado nunca se misturam)
  AND ("observed_benefit" IS NULL OR "status" = 'CONCLUIDA')
  AND (("status" = 'CONCLUIDA') = ("completed_at" IS NOT NULL)));

CREATE TABLE "improvement_evidence" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "client_id" UUID NOT NULL,
    "improvement_id" UUID NOT NULL,
    "url" TEXT NOT NULL,
    "label" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "improvement_evidence_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "improvement_evidence_client_id_improvement_id_url_key" ON "improvement_evidence"("client_id", "improvement_id", "url");
ALTER TABLE "improvement_evidence" ADD CONSTRAINT "improvement_evidence_client_id_improvement_id_fkey" FOREIGN KEY ("client_id", "improvement_id") REFERENCES "improvements"("client_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "improvement_evidence" ADD CONSTRAINT "improvement_evidence_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "improvement_evidence" ADD CONSTRAINT "improvement_evidence_values_check" CHECK (
  "url" ~ '^https://[^[:space:]]+$' AND char_length("url") <= 500
  AND ("label" IS NULL OR char_length(btrim("label")) BETWEEN 1 AND 120));

-- Gatilho das melhorias. Criacao: nasce interna, sem beneficio observado, planejada ou em andamento. Depois: categoria, cliente e
-- autoria nao mudam; o status segue a maquina (CONCLUIDA e final); so o ADMIN (ou o sistema) compartilha; melhoria concluida E
-- compartilhada tem o texto congelado (o que o cliente viu nao muda por baixo; para corrigir, a agencia deixa de compartilhar).
CREATE FUNCTION improvements_guard() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status NOT IN ('PLANEJADA', 'EM_ANDAMENTO') OR NEW.visibility <> 'INTERNO' OR NEW.observed_benefit IS NOT NULL THEN
      RAISE EXCEPTION 'improvements: a melhoria nasce interna, sem beneficio observado e nao concluida' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.id <> OLD.id OR NEW.client_id <> OLD.client_id OR NEW.category <> OLD.category OR NEW.created_by_id <> OLD.created_by_id OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'improvements: cliente, categoria e autoria nao mudam' USING ERRCODE = '42501';
  END IF;
  IF NEW.status <> OLD.status AND NOT (
       (OLD.status = 'PLANEJADA'    AND NEW.status IN ('EM_ANDAMENTO', 'CONCLUIDA', 'CANCELADA'))
    OR (OLD.status = 'EM_ANDAMENTO' AND NEW.status IN ('PLANEJADA', 'CONCLUIDA', 'CANCELADA'))
    OR (OLD.status = 'CANCELADA'    AND NEW.status = 'PLANEJADA')) THEN
    RAISE EXCEPTION 'improvements: transicao de status nao permitida (% para %)', OLD.status, NEW.status USING ERRCODE = '42501';
  END IF;
  IF NEW.visibility = 'COMPARTILHADO' AND OLD.visibility <> 'COMPARTILHADO' AND NOT (app_audience() = 'admin' OR app_is_system()) THEN
    RAISE EXCEPTION 'improvements: so o administrador compartilha com o cliente' USING ERRCODE = '42501';
  END IF;
  IF OLD.status = 'CONCLUIDA' AND OLD.visibility = 'COMPARTILHADO' AND NEW.visibility = 'COMPARTILHADO' AND (
       NEW.title <> OLD.title OR NEW.description <> OLD.description OR NEW.expected_benefit IS DISTINCT FROM OLD.expected_benefit
    OR NEW.observed_benefit IS DISTINCT FROM OLD.observed_benefit OR NEW.occurred_on <> OLD.occurred_on OR NEW.completed_at IS DISTINCT FROM OLD.completed_at) THEN
    RAISE EXCEPTION 'improvements: melhoria concluida e compartilhada nao muda; deixe de compartilhar para corrigir' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER improvements_guard BEFORE INSERT OR UPDATE ON improvements FOR EACH ROW EXECUTE FUNCTION improvements_guard();
ALTER TABLE improvements ENABLE ALWAYS TRIGGER improvements_guard;

-- Evidencia: so se acrescenta (sem UPDATE e sem DELETE) e nao em melhoria cancelada.
CREATE FUNCTION improvement_evidence_guard() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM improvements i WHERE i.client_id = NEW.client_id AND i.id = NEW.improvement_id AND i.status = 'CANCELADA') THEN
    RAISE EXCEPTION 'improvement_evidence: melhoria cancelada nao recebe evidencia' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER improvement_evidence_guard BEFORE INSERT ON improvement_evidence FOR EACH ROW EXECUTE FUNCTION improvement_evidence_guard();
ALTER TABLE improvement_evidence ENABLE ALWAYS TRIGGER improvement_evidence_guard;

GRANT SELECT, INSERT ON improvements, improvement_evidence TO nexo_app;
GRANT UPDATE ("title", "description", "expected_benefit", "observed_benefit", "occurred_on", "status", "visibility", "completed_at", "updated_by_id", "updated_at") ON improvements TO nexo_app;

ALTER TABLE improvements ENABLE ROW LEVEL SECURITY;
ALTER TABLE improvements FORCE ROW LEVEL SECURITY;
ALTER TABLE improvement_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE improvement_evidence FORCE ROW LEVEL SECURITY;

-- A agencia le e escreve tudo do cliente; o cliente (dono e colaborador) so le o que esta COMPARTILHADO e CONCLUIDO.
CREATE POLICY improvements_select ON improvements FOR SELECT TO nexo_app
  USING (app_in_scope(client_id) AND (app_is_agency() OR app_is_system() OR (visibility = 'COMPARTILHADO' AND status = 'CONCLUIDA')));
CREATE POLICY improvements_insert ON improvements FOR INSERT TO nexo_app WITH CHECK (app_in_scope(client_id) AND (app_is_agency() OR app_is_system()));
CREATE POLICY improvements_update ON improvements FOR UPDATE TO nexo_app USING (app_in_scope(client_id) AND (app_is_agency() OR app_is_system())) WITH CHECK (app_in_scope(client_id) AND (app_is_agency() OR app_is_system()));
-- Evidencia: aparece para quem enxerga a melhoria (a politica da tabela-mae vale dentro do EXISTS).
CREATE POLICY improvement_evidence_select ON improvement_evidence FOR SELECT TO nexo_app
  USING (app_in_scope(client_id) AND EXISTS (SELECT 1 FROM improvements i WHERE i.client_id = improvement_evidence.client_id AND i.id = improvement_evidence.improvement_id));
CREATE POLICY improvement_evidence_insert ON improvement_evidence FOR INSERT TO nexo_app WITH CHECK (app_in_scope(client_id) AND (app_is_agency() OR app_is_system()));

-- Aviso no sino quando uma melhoria concluida e compartilhada chega ao cliente.
ALTER TABLE notifications DROP CONSTRAINT notifications_values_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_values_check CHECK (
  "type" IN ('CONTENT_SENT_FOR_APPROVAL', 'CONTENT_APPROVED', 'CONTENT_CHANGES_REQUESTED', 'COMMENT_ADDED',
             'SCRIPT_SENT', 'SCRIPT_AWAITING_APPROVAL', 'RECORDING_SUBMITTED', 'RECORDING_RERECORD_REQUESTED', 'INVITATION_ACCEPTED',
             'INVOICE_ISSUED', 'PAYMENT_RECORDED', 'REPORT_PUBLISHED', 'CONTRACT_SHARED',
             'INVOICE_DUE_SOON', 'INVOICE_OVERDUE', 'IMPROVEMENT_SHARED')
  AND char_length(btrim("title")) BETWEEN 1 AND 160
  AND ("detail" IS NULL OR char_length("detail") <= 200)
  AND char_length("client_name") BETWEEN 1 AND 120
  AND char_length("href") BETWEEN 2 AND 300
  AND "href" ~ '^/[A-Za-z0-9/_?=&.%-]*$' AND "href" !~ '^//');
