-- Fase 4, entrega 2: indicadores (spec 0005, P1, D-0030). Tres tabelas: contas/canais, importacoes confirmadas e a serie de
-- indicadores. Camadas: GRANT minimo (sem DELETE), RLS forcada por cliente e papel (o cliente so ve o PUBLICADO), CHECKs do
-- formato, e um gatilho que torna o valor IMUTAVEL: so e permitido (a) marcar a revisao como substituida e (b) publicar uma vez.
-- Dado ausente nao tem linha: nunca existe zero inventado. Reversao: prisma/rollback/20261129100000_fase4_indicadores.down.sql

CREATE TABLE "social_accounts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "client_id" UUID NOT NULL,
    "network" TEXT NOT NULL,
    "handle" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "social_accounts_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "social_accounts_client_id_id_key" ON "social_accounts"("client_id", "id");
CREATE UNIQUE INDEX "social_accounts_client_id_network_handle_key" ON "social_accounts"("client_id", "network", "handle");
ALTER TABLE "social_accounts" ADD CONSTRAINT "social_accounts_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "social_accounts" ADD CONSTRAINT "social_accounts_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "social_accounts" ADD CONSTRAINT "social_accounts_values_check" CHECK (
  "network" IN ('INSTAGRAM', 'FACEBOOK', 'TIKTOK', 'YOUTUBE', 'LINKEDIN', 'SITE', 'OUTRA')
  AND char_length(btrim("handle")) BETWEEN 1 AND 80);

CREATE TABLE "metric_imports" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "client_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "source" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "file_hash" TEXT NOT NULL,
    "rows_read" INTEGER NOT NULL,
    "rows_created" INTEGER NOT NULL,
    "rows_revised" INTEGER NOT NULL,
    "rows_unchanged" INTEGER NOT NULL,
    "rows_absent" INTEGER NOT NULL,
    "rows_rejected" INTEGER NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "metric_imports_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "metric_imports_client_id_id_key" ON "metric_imports"("client_id", "id");
-- O mesmo arquivo (mesmo conteudo) nao entra duas vezes na mesma conta.
CREATE UNIQUE INDEX "metric_imports_client_id_account_id_file_hash_key" ON "metric_imports"("client_id", "account_id", "file_hash");
ALTER TABLE "metric_imports" ADD CONSTRAINT "metric_imports_client_id_account_id_fkey" FOREIGN KEY ("client_id", "account_id") REFERENCES "social_accounts"("client_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "metric_imports" ADD CONSTRAINT "metric_imports_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "metric_imports" ADD CONSTRAINT "metric_imports_values_check" CHECK (
  char_length(btrim("source")) BETWEEN 1 AND 80 AND char_length("file_name") BETWEEN 1 AND 200 AND "file_hash" ~ '^[0-9a-f]{64}$'
  AND "rows_read" >= 0 AND "rows_created" >= 0 AND "rows_revised" >= 0 AND "rows_unchanged" >= 0 AND "rows_absent" >= 0 AND "rows_rejected" >= 0);

CREATE TABLE "metric_snapshots" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "client_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "metric_key" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "origin" TEXT NOT NULL DEFAULT 'NAO_INFORMADO',
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "collected_on" DATE NOT NULL,
    "value" NUMERIC(18,4) NOT NULL,
    "source" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "evidence_url" TEXT,
    "note" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "supersedes_id" UUID,
    "is_current" BOOLEAN NOT NULL DEFAULT true,
    "import_id" UUID,
    "published_at" TIMESTAMPTZ(3),
    "published_by_id" UUID,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "metric_snapshots_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "metric_snapshots_client_id_id_key" ON "metric_snapshots"("client_id", "id");
-- Uma unica revisao ATUAL por serie e periodo (as antigas ficam, so deixam de ser atuais).
CREATE UNIQUE INDEX "metric_snapshots_current_key" ON "metric_snapshots"("client_id", "account_id", "metric_key", "period_start", "period_end", "source", "origin") WHERE "is_current";
CREATE INDEX "metric_snapshots_client_id_period_end_idx" ON "metric_snapshots"("client_id", "period_end" DESC);
ALTER TABLE "metric_snapshots" ADD CONSTRAINT "metric_snapshots_client_id_account_id_fkey" FOREIGN KEY ("client_id", "account_id") REFERENCES "social_accounts"("client_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "metric_snapshots" ADD CONSTRAINT "metric_snapshots_client_id_supersedes_id_fkey" FOREIGN KEY ("client_id", "supersedes_id") REFERENCES "metric_snapshots"("client_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "metric_snapshots" ADD CONSTRAINT "metric_snapshots_client_id_import_id_fkey" FOREIGN KEY ("client_id", "import_id") REFERENCES "metric_imports"("client_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "metric_snapshots" ADD CONSTRAINT "metric_snapshots_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "metric_snapshots" ADD CONSTRAINT "metric_snapshots_published_by_id_fkey" FOREIGN KEY ("published_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "metric_snapshots" ADD CONSTRAINT "metric_snapshots_values_check" CHECK (
  "metric_key" IN ('SEGUIDORES', 'VISUALIZACOES', 'ALCANCE', 'INTERACOES', 'CURTIDAS', 'COMENTARIOS', 'COMPARTILHAMENTOS', 'SALVAMENTOS',
                   'VISITAS_PERFIL', 'CLIQUES_LINK', 'PUBLICACOES', 'TAXA_ENGAJAMENTO')
  AND "unit" IN ('CONTAGEM', 'PERCENTUAL')
  AND "origin" IN ('ORGANICO', 'PAGO', 'TOTAL', 'NAO_INFORMADO')
  AND "method" IN ('MANUAL', 'IMPORTACAO', 'API')
  AND "period_end" >= "period_start" AND ("period_end" - "period_start") < 400
  AND ("metric_key" <> 'SEGUIDORES' OR "period_start" = "period_end")
  AND "value" >= 0 AND "value" < 1000000000000
  AND ("unit" <> 'CONTAGEM' OR "value" = trunc("value"))
  AND char_length(btrim("source")) BETWEEN 1 AND 80
  AND ("note" IS NULL OR char_length("note") <= 500)
  AND ("evidence_url" IS NULL OR ("evidence_url" ~ '^https://[^[:space:]]+$' AND char_length("evidence_url") <= 500))
  AND "revision" >= 1 AND ("revision" = 1) = ("supersedes_id" IS NULL)
  AND (("published_at" IS NULL) = ("published_by_id" IS NULL)));

-- Gatilho: o valor e imutavel. Na criacao: nasce atual e nao publicado; a revisao seguinte e da mesma serie e do mesmo
-- periodo, com numero uma unidade maior. Na atualizacao so mudam (a) is_current de verdadeiro para falso e (b) a publicacao,
-- uma vez, e so pelo ADMIN (ou pelo sistema). Apagar nao e permitido (sem DELETE e sem GRANT).
CREATE FUNCTION metric_snapshots_guard() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE prev record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT NEW.is_current OR NEW.published_at IS NOT NULL THEN
      RAISE EXCEPTION 'metric_snapshots: o indicador nasce atual e nao publicado' USING ERRCODE = '42501';
    END IF;
    IF NEW.supersedes_id IS NOT NULL THEN
      SELECT * INTO prev FROM metric_snapshots WHERE client_id = NEW.client_id AND id = NEW.supersedes_id;
      IF NOT FOUND OR prev.account_id <> NEW.account_id OR prev.metric_key <> NEW.metric_key OR prev.period_start <> NEW.period_start
         OR prev.period_end <> NEW.period_end OR prev.source <> NEW.source OR prev.origin <> NEW.origin OR NEW.revision <> prev.revision + 1 THEN
        RAISE EXCEPTION 'metric_snapshots: a revisao precisa ser da mesma serie e do mesmo periodo' USING ERRCODE = '42501';
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.id <> OLD.id OR NEW.client_id <> OLD.client_id OR NEW.account_id <> OLD.account_id OR NEW.metric_key <> OLD.metric_key OR NEW.unit <> OLD.unit
     OR NEW.origin <> OLD.origin OR NEW.period_start <> OLD.period_start OR NEW.period_end <> OLD.period_end OR NEW.collected_on <> OLD.collected_on
     OR NEW.value <> OLD.value OR NEW.source <> OLD.source OR NEW.method <> OLD.method OR NEW.evidence_url IS DISTINCT FROM OLD.evidence_url
     OR NEW.note IS DISTINCT FROM OLD.note OR NEW.revision <> OLD.revision OR NEW.supersedes_id IS DISTINCT FROM OLD.supersedes_id
     OR NEW.import_id IS DISTINCT FROM OLD.import_id OR NEW.created_by_id <> OLD.created_by_id OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'metric_snapshots: o valor de um indicador nao muda; crie uma nova revisao' USING ERRCODE = '42501';
  END IF;
  IF NEW.is_current AND NOT OLD.is_current THEN
    RAISE EXCEPTION 'metric_snapshots: uma revisao substituida nao volta a ser atual' USING ERRCODE = '42501';
  END IF;
  IF OLD.published_at IS NOT NULL AND (NEW.published_at IS DISTINCT FROM OLD.published_at OR NEW.published_by_id IS DISTINCT FROM OLD.published_by_id) THEN
    RAISE EXCEPTION 'metric_snapshots: indicador publicado nao muda a publicacao' USING ERRCODE = '42501';
  END IF;
  IF OLD.published_at IS NULL AND NEW.published_at IS NOT NULL AND NOT (app_audience() = 'admin' OR app_is_system()) THEN
    RAISE EXCEPTION 'metric_snapshots: so o administrador publica' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER metric_snapshots_guard BEFORE INSERT OR UPDATE ON metric_snapshots FOR EACH ROW EXECUTE FUNCTION metric_snapshots_guard();
ALTER TABLE metric_snapshots ENABLE ALWAYS TRIGGER metric_snapshots_guard;

GRANT SELECT, INSERT ON social_accounts, metric_imports, metric_snapshots TO nexo_app;
GRANT UPDATE ("active") ON social_accounts TO nexo_app;
GRANT UPDATE ("is_current", "published_at", "published_by_id") ON metric_snapshots TO nexo_app;

ALTER TABLE social_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE social_accounts FORCE ROW LEVEL SECURITY;
ALTER TABLE metric_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE metric_imports FORCE ROW LEVEL SECURITY;
ALTER TABLE metric_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE metric_snapshots FORCE ROW LEVEL SECURITY;

-- Contas: a agencia le e escreve; o cliente le (o nome do canal aparece nos cartoes).
CREATE POLICY social_accounts_select ON social_accounts FOR SELECT TO nexo_app USING (app_in_scope(client_id));
CREATE POLICY social_accounts_insert ON social_accounts FOR INSERT TO nexo_app WITH CHECK (app_in_scope(client_id) AND (app_is_agency() OR app_is_system()));
CREATE POLICY social_accounts_update ON social_accounts FOR UPDATE TO nexo_app USING (app_in_scope(client_id) AND (app_is_agency() OR app_is_system())) WITH CHECK (app_in_scope(client_id) AND (app_is_agency() OR app_is_system()));
-- Importacoes: so a agencia.
CREATE POLICY metric_imports_select ON metric_imports FOR SELECT TO nexo_app USING (app_in_scope(client_id) AND (app_is_agency() OR app_is_system()));
CREATE POLICY metric_imports_insert ON metric_imports FOR INSERT TO nexo_app WITH CHECK (app_in_scope(client_id) AND (app_is_agency() OR app_is_system()));
-- Indicadores: a agencia ve tudo; o cliente so o PUBLICADO. So a agencia escreve (o gatilho limita o que muda).
CREATE POLICY metric_snapshots_select ON metric_snapshots FOR SELECT TO nexo_app USING (app_in_scope(client_id) AND (app_is_agency() OR app_is_system() OR published_at IS NOT NULL));
CREATE POLICY metric_snapshots_insert ON metric_snapshots FOR INSERT TO nexo_app WITH CHECK (app_in_scope(client_id) AND (app_is_agency() OR app_is_system()));
CREATE POLICY metric_snapshots_update ON metric_snapshots FOR UPDATE TO nexo_app USING (app_in_scope(client_id) AND (app_is_agency() OR app_is_system())) WITH CHECK (app_in_scope(client_id) AND (app_is_agency() OR app_is_system()));
