-- Fase 4, entrega 3: central de links (spec 0005, P2, D-0030). Paginas de links, botoes e os numeros de visitas e cliques por
-- periodo, cadastrados a mao (nao ha API de terceiros nem leitura automatica). Mesmas camadas dos indicadores: GRANT minimo
-- (sem DELETE), RLS forcada por cliente e papel (o cliente so ve o PUBLICADO), CHECKs de formato e gatilho que torna o valor
-- IMUTAVEL (revisao = nova linha; publicar so o ADMIN, uma vez). Dado ausente = sem linha, nunca zero.
-- Reversao: prisma/rollback/20261130100000_fase4_links.down.sql

CREATE TABLE "link_pages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "client_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "link_pages_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "link_pages_client_id_id_key" ON "link_pages"("client_id", "id");
CREATE UNIQUE INDEX "link_pages_client_id_url_key" ON "link_pages"("client_id", "url");
ALTER TABLE "link_pages" ADD CONSTRAINT "link_pages_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "link_pages" ADD CONSTRAINT "link_pages_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "link_pages" ADD CONSTRAINT "link_pages_values_check" CHECK (
  char_length(btrim("title")) BETWEEN 1 AND 120
  AND "url" ~ '^https://[^[:space:]]+$' AND char_length("url") <= 500);

CREATE TABLE "link_buttons" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "client_id" UUID NOT NULL,
    "page_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "destination_url" TEXT NOT NULL,
    "origin" TEXT,
    "utm_source" TEXT,
    "utm_medium" TEXT,
    "utm_campaign" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "link_buttons_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "link_buttons_client_id_id_key" ON "link_buttons"("client_id", "id");
CREATE UNIQUE INDEX "link_buttons_client_id_page_id_label_key" ON "link_buttons"("client_id", "page_id", "label");
ALTER TABLE "link_buttons" ADD CONSTRAINT "link_buttons_client_id_page_id_fkey" FOREIGN KEY ("client_id", "page_id") REFERENCES "link_pages"("client_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "link_buttons" ADD CONSTRAINT "link_buttons_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "link_buttons" ADD CONSTRAINT "link_buttons_values_check" CHECK (
  char_length(btrim("label")) BETWEEN 1 AND 80
  AND "destination_url" ~ '^https://[^[:space:]]+$' AND char_length("destination_url") <= 500
  AND ("origin" IS NULL OR char_length("origin") BETWEEN 1 AND 80)
  AND ("utm_source" IS NULL OR "utm_source" ~ '^[A-Za-z0-9_.-]{1,60}$')
  AND ("utm_medium" IS NULL OR "utm_medium" ~ '^[A-Za-z0-9_.-]{1,60}$')
  AND ("utm_campaign" IS NULL OR "utm_campaign" ~ '^[A-Za-z0-9_.-]{1,60}$'));

CREATE TABLE "link_metrics" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "client_id" UUID NOT NULL,
    "page_id" UUID NOT NULL,
    "button_id" UUID,
    "metric_key" TEXT NOT NULL,
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "value" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "evidence_url" TEXT,
    "note" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "supersedes_id" UUID,
    "is_current" BOOLEAN NOT NULL DEFAULT true,
    "published_at" TIMESTAMPTZ(3),
    "published_by_id" UUID,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "link_metrics_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "link_metrics_client_id_id_key" ON "link_metrics"("client_id", "id");
-- Uma unica revisao ATUAL por pagina (ou botao), metrica, periodo e fonte. `button_id` nulo = total da pagina.
CREATE UNIQUE INDEX "link_metrics_current_key" ON "link_metrics"("client_id", "page_id", COALESCE("button_id", '00000000-0000-0000-0000-000000000000'::uuid), "metric_key", "period_start", "period_end", "source") WHERE "is_current";
CREATE INDEX "link_metrics_client_id_period_end_idx" ON "link_metrics"("client_id", "period_end" DESC);
ALTER TABLE "link_metrics" ADD CONSTRAINT "link_metrics_client_id_page_id_fkey" FOREIGN KEY ("client_id", "page_id") REFERENCES "link_pages"("client_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "link_metrics" ADD CONSTRAINT "link_metrics_client_id_button_id_fkey" FOREIGN KEY ("client_id", "button_id") REFERENCES "link_buttons"("client_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "link_metrics" ADD CONSTRAINT "link_metrics_client_id_supersedes_id_fkey" FOREIGN KEY ("client_id", "supersedes_id") REFERENCES "link_metrics"("client_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "link_metrics" ADD CONSTRAINT "link_metrics_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "link_metrics" ADD CONSTRAINT "link_metrics_published_by_id_fkey" FOREIGN KEY ("published_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "link_metrics" ADD CONSTRAINT "link_metrics_values_check" CHECK (
  "metric_key" IN ('VISITAS', 'CLIQUES')
  AND "period_end" >= "period_start" AND ("period_end" - "period_start") < 400
  AND "value" >= 0
  AND char_length(btrim("source")) BETWEEN 1 AND 80
  AND ("note" IS NULL OR char_length("note") <= 500)
  AND ("evidence_url" IS NULL OR ("evidence_url" ~ '^https://[^[:space:]]+$' AND char_length("evidence_url") <= 500))
  -- visitas so existem para a pagina inteira (o botao nao tem "visita")
  AND ("metric_key" <> 'VISITAS' OR "button_id" IS NULL)
  AND "revision" >= 1 AND ("revision" = 1) = ("supersedes_id" IS NULL)
  AND (("published_at" IS NULL) = ("published_by_id" IS NULL)));

-- Gatilho (mesma regra dos indicadores): nasce atual e nao publicado; a revisao e da mesma serie e do mesmo periodo; depois so
-- mudam is_current (verdadeiro para falso) e a publicacao (uma vez, so pelo ADMIN ou pelo sistema).
CREATE FUNCTION link_metrics_guard() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE prev record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT NEW.is_current OR NEW.published_at IS NOT NULL THEN
      RAISE EXCEPTION 'link_metrics: o numero nasce atual e nao publicado' USING ERRCODE = '42501';
    END IF;
    IF NEW.supersedes_id IS NOT NULL THEN
      SELECT * INTO prev FROM link_metrics WHERE client_id = NEW.client_id AND id = NEW.supersedes_id;
      IF NOT FOUND OR prev.page_id <> NEW.page_id OR prev.button_id IS DISTINCT FROM NEW.button_id OR prev.metric_key <> NEW.metric_key
         OR prev.period_start <> NEW.period_start OR prev.period_end <> NEW.period_end OR prev.source <> NEW.source OR NEW.revision <> prev.revision + 1 THEN
        RAISE EXCEPTION 'link_metrics: a revisao precisa ser da mesma serie e do mesmo periodo' USING ERRCODE = '42501';
      END IF;
    END IF;
    -- o botao precisa ser da pagina informada
    IF NEW.button_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM link_buttons b WHERE b.client_id = NEW.client_id AND b.id = NEW.button_id AND b.page_id = NEW.page_id) THEN
      RAISE EXCEPTION 'link_metrics: o botao nao e desta pagina' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.id <> OLD.id OR NEW.client_id <> OLD.client_id OR NEW.page_id <> OLD.page_id OR NEW.button_id IS DISTINCT FROM OLD.button_id
     OR NEW.metric_key <> OLD.metric_key OR NEW.period_start <> OLD.period_start OR NEW.period_end <> OLD.period_end OR NEW.value <> OLD.value
     OR NEW.source <> OLD.source OR NEW.evidence_url IS DISTINCT FROM OLD.evidence_url OR NEW.note IS DISTINCT FROM OLD.note
     OR NEW.revision <> OLD.revision OR NEW.supersedes_id IS DISTINCT FROM OLD.supersedes_id OR NEW.created_by_id <> OLD.created_by_id OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'link_metrics: o valor nao muda; crie uma nova revisao' USING ERRCODE = '42501';
  END IF;
  IF NEW.is_current AND NOT OLD.is_current THEN
    RAISE EXCEPTION 'link_metrics: uma revisao substituida nao volta a ser atual' USING ERRCODE = '42501';
  END IF;
  IF OLD.published_at IS NOT NULL AND (NEW.published_at IS DISTINCT FROM OLD.published_at OR NEW.published_by_id IS DISTINCT FROM OLD.published_by_id) THEN
    RAISE EXCEPTION 'link_metrics: numero publicado nao muda a publicacao' USING ERRCODE = '42501';
  END IF;
  IF OLD.published_at IS NULL AND NEW.published_at IS NOT NULL AND NOT (app_audience() = 'admin' OR app_is_system()) THEN
    RAISE EXCEPTION 'link_metrics: so o administrador publica' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER link_metrics_guard BEFORE INSERT OR UPDATE ON link_metrics FOR EACH ROW EXECUTE FUNCTION link_metrics_guard();
ALTER TABLE link_metrics ENABLE ALWAYS TRIGGER link_metrics_guard;

GRANT SELECT, INSERT ON link_pages, link_buttons, link_metrics TO nexo_app;
GRANT UPDATE ("active") ON link_pages TO nexo_app;
GRANT UPDATE ("active") ON link_buttons TO nexo_app;
GRANT UPDATE ("is_current", "published_at", "published_by_id") ON link_metrics TO nexo_app;

ALTER TABLE link_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE link_pages FORCE ROW LEVEL SECURITY;
ALTER TABLE link_buttons ENABLE ROW LEVEL SECURITY;
ALTER TABLE link_buttons FORCE ROW LEVEL SECURITY;
ALTER TABLE link_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE link_metrics FORCE ROW LEVEL SECURITY;

-- Paginas e botoes: a agencia le e escreve; o cliente le (o nome do botao aparece nos cartoes).
CREATE POLICY link_pages_select ON link_pages FOR SELECT TO nexo_app USING (app_in_scope(client_id));
CREATE POLICY link_pages_insert ON link_pages FOR INSERT TO nexo_app WITH CHECK (app_in_scope(client_id) AND (app_is_agency() OR app_is_system()));
CREATE POLICY link_pages_update ON link_pages FOR UPDATE TO nexo_app USING (app_in_scope(client_id) AND (app_is_agency() OR app_is_system())) WITH CHECK (app_in_scope(client_id) AND (app_is_agency() OR app_is_system()));
CREATE POLICY link_buttons_select ON link_buttons FOR SELECT TO nexo_app USING (app_in_scope(client_id));
CREATE POLICY link_buttons_insert ON link_buttons FOR INSERT TO nexo_app WITH CHECK (app_in_scope(client_id) AND (app_is_agency() OR app_is_system()));
CREATE POLICY link_buttons_update ON link_buttons FOR UPDATE TO nexo_app USING (app_in_scope(client_id) AND (app_is_agency() OR app_is_system())) WITH CHECK (app_in_scope(client_id) AND (app_is_agency() OR app_is_system()));
-- Numeros: a agencia ve tudo; o cliente so o PUBLICADO.
CREATE POLICY link_metrics_select ON link_metrics FOR SELECT TO nexo_app USING (app_in_scope(client_id) AND (app_is_agency() OR app_is_system() OR published_at IS NOT NULL));
CREATE POLICY link_metrics_insert ON link_metrics FOR INSERT TO nexo_app WITH CHECK (app_in_scope(client_id) AND (app_is_agency() OR app_is_system()));
CREATE POLICY link_metrics_update ON link_metrics FOR UPDATE TO nexo_app USING (app_in_scope(client_id) AND (app_is_agency() OR app_is_system())) WITH CHECK (app_in_scope(client_id) AND (app_is_agency() OR app_is_system()));
