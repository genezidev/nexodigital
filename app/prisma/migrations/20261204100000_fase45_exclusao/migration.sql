-- Fase 4.5, lote C (pedido do dono, 2026-12-01): excluir DEFINITIVAMENTE cliente, plano e assinatura, e editar plano.
-- O app continua SEM nenhum GRANT de DELETE nas tabelas de historico. A unica porta e um conjunto de funcoes SECURITY DEFINER,
-- que (1) conferem ADMIN e o nome digitado, (2) apagam e guardam, no MESMO comando, a copia de tudo o que saiu
-- (purge_snapshots, ilegivel para o app, expira em 14 dias) e (3) so enquanto rodam suspendem os gatilhos que recusam apagar.
-- A suspensao e uma linha em purge_marks com o numero da transacao: o app nao tem como criar essa linha.
-- Reversao: prisma/rollback/20261204100000_fase45_exclusao.down.sql

-- ---------- 1) Tabelas ----------
CREATE TABLE "purge_marks" (
  "txid" BIGINT NOT NULL,
  CONSTRAINT "purge_marks_pkey" PRIMARY KEY ("txid")
);

CREATE TABLE "purge_snapshots" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "kind" TEXT NOT NULL,
  "entity_id" UUID NOT NULL,
  "actor_id" UUID NOT NULL,
  "data" JSONB NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "purge_snapshots_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "purge_snapshots_expires_at_idx" ON "purge_snapshots"("expires_at");
ALTER TABLE purge_snapshots ADD CONSTRAINT purge_snapshots_kind_check CHECK (kind IN ('client', 'plan', 'subscription'));

-- Maior numero de recibo ja emitido por ano: apagar pagamentos nao pode fazer um numero de recibo voltar a ser usado.
CREATE TABLE "receipt_counters" (
  "year" INTEGER NOT NULL,
  "last_seq" INTEGER NOT NULL,
  CONSTRAINT "receipt_counters_pkey" PRIMARY KEY ("year")
);

REVOKE ALL ON purge_marks, purge_snapshots, receipt_counters FROM PUBLIC;
REVOKE ALL ON purge_marks, purge_snapshots, receipt_counters FROM nexo_app;

CREATE FUNCTION nexo_purging() RETURNS boolean
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$ SELECT EXISTS (SELECT 1 FROM purge_marks WHERE txid = txid_current_if_assigned()) $$;
GRANT EXECUTE ON FUNCTION nexo_purging() TO nexo_app;

-- ---------- 2) Gatilhos que recusam apagar: param so durante a exclusao definitiva ----------
DROP TRIGGER service_plans_guard ON service_plans;
CREATE TRIGGER service_plans_guard BEFORE UPDATE OR DELETE ON service_plans
  FOR EACH ROW WHEN (NOT nexo_purging()) EXECUTE FUNCTION service_plans_guard();
ALTER TABLE service_plans ENABLE ALWAYS TRIGGER service_plans_guard;
DROP TRIGGER content_versions_guard ON content_versions;
CREATE TRIGGER content_versions_guard BEFORE INSERT OR UPDATE OR DELETE ON content_versions
  FOR EACH ROW WHEN (NOT nexo_purging()) EXECUTE FUNCTION content_versions_guard();
ALTER TABLE content_versions ENABLE ALWAYS TRIGGER content_versions_guard;
DROP TRIGGER approvals_guard ON approvals;
CREATE TRIGGER approvals_guard BEFORE INSERT OR UPDATE OR DELETE ON approvals
  FOR EACH ROW WHEN (NOT nexo_purging()) EXECUTE FUNCTION approvals_guard();
ALTER TABLE approvals ENABLE ALWAYS TRIGGER approvals_guard;
DROP TRIGGER comments_guard ON comments;
CREATE TRIGGER comments_guard BEFORE INSERT OR UPDATE OR DELETE ON comments
  FOR EACH ROW WHEN (NOT nexo_purging()) EXECUTE FUNCTION comments_guard();
ALTER TABLE comments ENABLE ALWAYS TRIGGER comments_guard;
DROP TRIGGER asset_links_guard ON asset_links;
CREATE TRIGGER asset_links_guard BEFORE INSERT OR UPDATE OR DELETE ON asset_links
  FOR EACH ROW WHEN (NOT nexo_purging()) EXECUTE FUNCTION asset_links_guard();
ALTER TABLE asset_links ENABLE ALWAYS TRIGGER asset_links_guard;
DROP TRIGGER media_links_guard ON media_links;
CREATE TRIGGER media_links_guard BEFORE INSERT OR DELETE ON media_links
  FOR EACH ROW WHEN (NOT nexo_purging()) EXECUTE FUNCTION media_links_guard();
ALTER TABLE media_links ENABLE ALWAYS TRIGGER media_links_guard;
DROP TRIGGER payments_guard ON payments;
CREATE TRIGGER payments_guard BEFORE INSERT OR UPDATE OR DELETE ON payments
  FOR EACH ROW WHEN (NOT nexo_purging()) EXECUTE FUNCTION payments_guard();
ALTER TABLE payments ENABLE ALWAYS TRIGGER payments_guard;
DROP TRIGGER invoices_guard ON invoices;
CREATE TRIGGER invoices_guard BEFORE UPDATE OR DELETE ON invoices
  FOR EACH ROW WHEN (NOT nexo_purging()) EXECUTE FUNCTION invoices_guard();
ALTER TABLE invoices ENABLE ALWAYS TRIGGER invoices_guard;
DROP TRIGGER contract_versions_guard ON contract_versions;
CREATE TRIGGER contract_versions_guard BEFORE UPDATE OR DELETE ON contract_versions
  FOR EACH ROW WHEN (NOT nexo_purging()) EXECUTE FUNCTION contract_versions_guard();
ALTER TABLE contract_versions ENABLE ALWAYS TRIGGER contract_versions_guard;
DROP TRIGGER contracts_guard ON contracts;
CREATE TRIGGER contracts_guard BEFORE UPDATE OR DELETE ON contracts
  FOR EACH ROW WHEN (NOT nexo_purging()) EXECUTE FUNCTION contracts_guard();
ALTER TABLE contracts ENABLE ALWAYS TRIGGER contracts_guard;
DROP TRIGGER report_versions_guard ON report_versions;
CREATE TRIGGER report_versions_guard BEFORE INSERT OR UPDATE OR DELETE ON report_versions
  FOR EACH ROW WHEN (NOT nexo_purging()) EXECUTE FUNCTION report_versions_guard();
ALTER TABLE report_versions ENABLE ALWAYS TRIGGER report_versions_guard;

-- Auditoria: o UPDATE (inclusive o SET NULL de chave estrangeira) segue sempre recusado; so o DELETE tem a excecao.
DROP TRIGGER audit_logs_no_change ON audit_logs;
CREATE TRIGGER audit_logs_no_change BEFORE UPDATE ON audit_logs FOR EACH ROW EXECUTE FUNCTION audit_logs_immutable();
CREATE TRIGGER audit_logs_no_delete BEFORE DELETE ON audit_logs FOR EACH ROW WHEN (NOT nexo_purging()) EXECUTE FUNCTION audit_logs_immutable();
ALTER TABLE audit_logs ENABLE ALWAYS TRIGGER audit_logs_no_change;
ALTER TABLE audit_logs ENABLE ALWAYS TRIGGER audit_logs_no_delete;

-- ---------- 3) Numero de recibo ----------
CREATE OR REPLACE FUNCTION payments_guard() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  inv invoices%ROWTYPE;
  orig payments%ROWTYPE;
  net integer;
  yr integer;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'payments: pagamento nao se altera nem se apaga; estorne' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO inv FROM invoices WHERE id = NEW.invoice_id AND client_id = NEW.client_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'payments: cobranca inexistente neste cliente' USING ERRCODE = '23503';
  END IF;
  IF inv.status <> 'ABERTA' THEN
    RAISE EXCEPTION 'payments: so cobranca ABERTA recebe pagamento ou estorno' USING ERRCODE = '23514';
  END IF;
  SELECT COALESCE(SUM(CASE WHEN kind = 'PAGAMENTO' THEN amount_cents ELSE -amount_cents END), 0) INTO net
    FROM payments WHERE invoice_id = NEW.invoice_id;
  IF NEW.kind = 'PAGAMENTO' THEN
    IF net + NEW.amount_cents > inv.amount_cents THEN
      RAISE EXCEPTION 'payments: pagamento acima do saldo da cobranca' USING ERRCODE = '23514';
    END IF;
    yr := EXTRACT(YEAR FROM now())::integer;
    PERFORM pg_advisory_xact_lock(hashtext('payments_receipt_' || yr::text));
    NEW.receipt_year := yr;
    NEW.receipt_seq := GREATEST(COALESCE((SELECT MAX(receipt_seq) FROM payments WHERE receipt_year = yr), 0), COALESCE((SELECT last_seq FROM receipt_counters WHERE year = yr), 0)) + 1;
  ELSE
    SELECT * INTO orig FROM payments WHERE id = NEW.reversal_of_id AND client_id = NEW.client_id;
    IF NOT FOUND OR orig.kind <> 'PAGAMENTO' OR orig.invoice_id <> NEW.invoice_id OR orig.amount_cents <> NEW.amount_cents THEN
      RAISE EXCEPTION 'payments: estorno precisa ser do mesmo pagamento (mesma cobranca e mesmo valor)' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

-- ---------- 4) Plano passa a ser editavel (a assinatura guarda o proprio retrato e nao muda); codigo e versao nao mudam ----------
CREATE OR REPLACE FUNCTION service_plans_guard() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'service_plans: plano publicado nao e apagado' USING ERRCODE = '42501';
  END IF;
  IF NEW.id <> OLD.id OR NEW.code <> OLD.code OR NEW.version <> OLD.version OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'service_plans: codigo e versao do plano nao mudam' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
GRANT UPDATE (name, monthly_amount_cents, monthly_quota, revisions_per_piece, approval_deadline_business_days, scope, exclusions) ON service_plans TO nexo_app;

-- ---------- 5) Exclusao definitiva ----------
CREATE FUNCTION purge_take(snap jsonb, tbl text, cond text, ids uuid[]) RETURNS jsonb
  LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  gone jsonb;
BEGIN
  EXECUTE format('WITH d AS (DELETE FROM %I WHERE %s RETURNING *) SELECT COALESCE(jsonb_agg(to_jsonb(d)), ''[]''::jsonb) FROM d', tbl, cond)
    INTO gone USING ids;
  RETURN jsonb_set(snap, ARRAY[tbl], COALESCE(snap -> tbl, '[]'::jsonb) || gone);
END
$$;

CREATE FUNCTION purge_assert_admin(p_actor uuid) RETURNS void
  LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF current_setting('app.system', true) IS DISTINCT FROM 'on'
     OR NOT EXISTS (SELECT 1 FROM users WHERE id = p_actor AND role = 'ADMIN' AND NOT banned) THEN
    RAISE EXCEPTION 'exclusao definitiva: so o administrador' USING ERRCODE = '42501';
  END IF;
END
$$;

CREATE FUNCTION purge_counts(snap jsonb) RETURNS jsonb
  LANGUAGE sql IMMUTABLE
  AS $$ SELECT COALESCE(jsonb_object_agg(key, jsonb_array_length(value)) FILTER (WHERE jsonb_array_length(value) > 0), '{}'::jsonb) FROM jsonb_each(snap) $$;

CREATE FUNCTION purge_keep_receipts(invoice_ids uuid[]) RETURNS void
  LANGUAGE sql SET search_path = public, pg_temp AS $$
  INSERT INTO receipt_counters (year, last_seq)
  SELECT receipt_year, MAX(receipt_seq) FROM payments WHERE invoice_id = ANY (invoice_ids) AND receipt_seq IS NOT NULL GROUP BY receipt_year
  ON CONFLICT (year) DO UPDATE SET last_seq = GREATEST(receipt_counters.last_seq, EXCLUDED.last_seq)
$$;

-- Assinaturas e o que nasceu delas: ciclos, pecas (versoes, aprovacoes, comentarios, midia), roteiros das pecas, cobrancas,
-- pagamentos e avisos que apontavam para essas coisas. O que e do cliente (contratos, relatorios, indicadores...) fica.
CREATE FUNCTION purge_subscriptions(snap jsonb, sub_ids uuid[]) RETURNS jsonb
  LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  cycle_ids uuid[];
  content_ids uuid[];
  version_ids uuid[];
  script_ids uuid[];
  recording_ids uuid[];
  invoice_ids uuid[];
  asset_ids uuid[];
  notice_ids uuid[];
BEGIN
  cycle_ids := ARRAY(SELECT id FROM editorial_cycles WHERE subscription_id = ANY (sub_ids));
  content_ids := ARRAY(SELECT id FROM contents WHERE cycle_id = ANY (cycle_ids));
  version_ids := ARRAY(SELECT id FROM content_versions WHERE content_id = ANY (content_ids));
  script_ids := ARRAY(SELECT id FROM scripts WHERE content_id = ANY (content_ids));
  recording_ids := ARRAY(SELECT id FROM recordings WHERE script_id = ANY (script_ids));
  invoice_ids := ARRAY(SELECT id FROM invoices WHERE subscription_id = ANY (sub_ids));
  asset_ids := ARRAY(SELECT DISTINCT asset_id FROM asset_links
    WHERE version_id = ANY (version_ids) OR script_id = ANY (script_ids) OR recording_id = ANY (recording_ids) OR content_id = ANY (content_ids));
  notice_ids := ARRAY(SELECT id FROM notifications
    WHERE entity_id = ANY ((sub_ids || cycle_ids || content_ids || version_ids || script_ids || recording_ids || invoice_ids)::text[]));

  PERFORM purge_keep_receipts(invoice_ids);
  snap := purge_take(snap, 'email_outbox', 'notification_id = ANY ($1)', notice_ids);
  snap := purge_take(snap, 'notifications', 'id = ANY ($1)', notice_ids);
  snap := purge_take(snap, 'payments', 'invoice_id = ANY ($1)', invoice_ids);
  snap := purge_take(snap, 'invoice_internal', 'invoice_id = ANY ($1)', invoice_ids);
  snap := purge_take(snap, 'invoices', 'id = ANY ($1)', invoice_ids);
  snap := purge_take(snap, 'approvals', 'content_id = ANY ($1)', content_ids);
  snap := purge_take(snap, 'comments', 'content_id = ANY ($1)', content_ids);
  snap := purge_take(snap, 'comments', 'script_id = ANY ($1)', script_ids);
  snap := purge_take(snap, 'asset_links', 'version_id = ANY ($1)', version_ids);
  snap := purge_take(snap, 'asset_links', 'script_id = ANY ($1)', script_ids);
  snap := purge_take(snap, 'asset_links', 'recording_id = ANY ($1)', recording_ids);
  snap := purge_take(snap, 'asset_links', 'content_id = ANY ($1)', content_ids);
  snap := purge_take(snap, 'media_links', 'version_id = ANY ($1)', version_ids);
  snap := purge_take(snap, 'media_links', 'script_id = ANY ($1)', script_ids);
  snap := purge_take(snap, 'media_links', 'recording_id = ANY ($1)', recording_ids);
  snap := purge_take(snap, 'assets', 'id = ANY ($1) AND NOT EXISTS (SELECT 1 FROM asset_links l WHERE l.asset_id = assets.id)', asset_ids);
  snap := purge_take(snap, 'recordings', 'id = ANY ($1)', recording_ids);
  snap := purge_take(snap, 'script_scenes', 'script_id = ANY ($1)', script_ids);
  snap := purge_take(snap, 'scripts', 'id = ANY ($1)', script_ids);
  WITH a AS (DELETE FROM contents WHERE id = ANY (content_ids) RETURNING *), b AS (DELETE FROM content_versions WHERE content_id = ANY (content_ids) RETURNING *)
  SELECT snap || jsonb_build_object('contents', COALESCE((SELECT jsonb_agg(to_jsonb(a)) FROM a), '[]'::jsonb),
                                   'content_versions', COALESCE((SELECT jsonb_agg(to_jsonb(b)) FROM b), '[]'::jsonb)) INTO snap;
  snap := purge_take(snap, 'editorial_cycles', 'id = ANY ($1)', cycle_ids);
  snap := purge_take(snap, 'subscriptions', 'id = ANY ($1)', sub_ids);
  RETURN snap;
END
$$;

CREATE FUNCTION purge_storage_keys(snap jsonb) RETURNS jsonb
  LANGUAGE sql IMMUTABLE
  AS $$ SELECT COALESCE(jsonb_agg(a ->> 'storage_key'), '[]'::jsonb) FROM jsonb_array_elements(COALESCE(snap -> 'assets', '[]'::jsonb)) a $$;

-- Cliente: tudo o que e dele, a trilha de auditoria dele e as contas de acesso que so existiam por causa dele.
-- Conta que ainda tem historico em outro cliente nao e apagada: e anonimizada e bloqueada.
CREATE FUNCTION nexo_purge_client(p_client uuid, p_actor uuid, p_confirm text, p_dry boolean) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  target clients%ROWTYPE;
  ids uuid[] := ARRAY[p_client];
  people uuid[];
  person uuid;
  snap jsonb := '{}'::jsonb;
  removed int := 0;
  anonymized int := 0;
BEGIN
  PERFORM purge_assert_admin(p_actor);
  SELECT * INTO target FROM clients WHERE id = p_client FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'exclusao definitiva: cliente inexistente' USING ERRCODE = 'P0002';
  END IF;
  IF NOT p_dry AND btrim(COALESCE(p_confirm, '')) IS DISTINCT FROM btrim(target.name) THEN
    RAISE EXCEPTION 'exclusao definitiva: nome nao confere' USING ERRCODE = '22023';
  END IF;

  BEGIN
    INSERT INTO purge_marks (txid) VALUES (txid_current()) ON CONFLICT DO NOTHING;
    people := ARRAY(
      SELECT u.id FROM users u WHERE u.role = 'USER' AND u.id IN (
        SELECT user_id FROM client_members WHERE client_id = p_client AND role <> 'STAFF'
        UNION SELECT used_by_user_id FROM invitations WHERE client_id = p_client AND used_by_user_id IS NOT NULL));
    PERFORM purge_keep_receipts(ARRAY(SELECT id FROM invoices WHERE client_id = p_client));
      snap := purge_take(snap, 'email_outbox', 'notification_id IN (SELECT id FROM notifications WHERE client_id = ANY ($1))', ids);
      snap := purge_take(snap, 'payments', 'client_id = ANY ($1)', ids);
      snap := purge_take(snap, 'invoice_internal', 'client_id = ANY ($1)', ids);
      snap := purge_take(snap, 'invoices', 'client_id = ANY ($1)', ids);
      WITH a AS (DELETE FROM contracts WHERE client_id = ANY (ids) RETURNING *), b AS (DELETE FROM contract_versions WHERE client_id = ANY (ids) RETURNING *)
      SELECT snap || jsonb_build_object('contracts', COALESCE((SELECT jsonb_agg(to_jsonb(a)) FROM a), '[]'::jsonb),
                                       'contract_versions', COALESCE((SELECT jsonb_agg(to_jsonb(b)) FROM b), '[]'::jsonb)) INTO snap;
      snap := purge_take(snap, 'report_versions', 'client_id = ANY ($1)', ids);
      snap := purge_take(snap, 'reports', 'client_id = ANY ($1)', ids);
      snap := purge_take(snap, 'link_metrics', 'client_id = ANY ($1)', ids);
      snap := purge_take(snap, 'link_buttons', 'client_id = ANY ($1)', ids);
      snap := purge_take(snap, 'link_pages', 'client_id = ANY ($1)', ids);
      snap := purge_take(snap, 'metric_snapshots', 'client_id = ANY ($1)', ids);
      snap := purge_take(snap, 'metric_imports', 'client_id = ANY ($1)', ids);
      snap := purge_take(snap, 'social_accounts', 'client_id = ANY ($1)', ids);
      snap := purge_take(snap, 'meeting_tasks', 'client_id = ANY ($1)', ids);
      snap := purge_take(snap, 'meeting_decisions', 'client_id = ANY ($1)', ids);
      snap := purge_take(snap, 'meetings', 'client_id = ANY ($1)', ids);
      snap := purge_take(snap, 'improvement_evidence', 'client_id = ANY ($1)', ids);
      snap := purge_take(snap, 'improvements', 'client_id = ANY ($1)', ids);
      snap := purge_take(snap, 'notifications', 'client_id = ANY ($1)', ids);
      snap := purge_take(snap, 'approvals', 'client_id = ANY ($1)', ids);
      snap := purge_take(snap, 'comments', 'client_id = ANY ($1)', ids);
      snap := purge_take(snap, 'asset_links', 'client_id = ANY ($1)', ids);
      snap := purge_take(snap, 'media_links', 'client_id = ANY ($1)', ids);
      snap := purge_take(snap, 'assets', 'client_id = ANY ($1)', ids);
      snap := purge_take(snap, 'recordings', 'client_id = ANY ($1)', ids);
      snap := purge_take(snap, 'script_scenes', 'client_id = ANY ($1)', ids);
      snap := purge_take(snap, 'scripts', 'client_id = ANY ($1)', ids);
      WITH a AS (DELETE FROM contents WHERE client_id = ANY (ids) RETURNING *), b AS (DELETE FROM content_versions WHERE client_id = ANY (ids) RETURNING *)
      SELECT snap || jsonb_build_object('contents', COALESCE((SELECT jsonb_agg(to_jsonb(a)) FROM a), '[]'::jsonb),
                                       'content_versions', COALESCE((SELECT jsonb_agg(to_jsonb(b)) FROM b), '[]'::jsonb)) INTO snap;
      snap := purge_take(snap, 'editorial_cycles', 'client_id = ANY ($1)', ids);
      snap := purge_take(snap, 'subscriptions', 'client_id = ANY ($1)', ids);
      snap := purge_take(snap, 'invitations', 'client_id = ANY ($1)', ids);
      snap := purge_take(snap, 'client_members', 'client_id = ANY ($1)', ids);
      snap := purge_take(snap, 'audit_logs', 'client_id = ANY ($1) OR entity_id IN (SELECT x::text FROM unnest($1) x)', ids);
      UPDATE sessions SET active_client_id = NULL WHERE active_client_id = p_client;
      snap := purge_take(snap, 'clients', 'id = ANY ($1)', ids);

    FOREACH person IN ARRAY people LOOP
      CONTINUE WHEN EXISTS (SELECT 1 FROM client_members WHERE user_id = person);
      snap := purge_take(snap, 'email_outbox', 'user_id = ANY ($1)', ARRAY[person]);
      snap := purge_take(snap, 'notification_preferences', 'user_id = ANY ($1)', ARRAY[person]);
      snap := purge_take(snap, 'accounts', 'user_id = ANY ($1)', ARRAY[person]);
      snap := purge_take(snap, 'audit_logs', 'client_id IS NULL AND (actor_id = ANY ($1) OR entity_id IN (SELECT x::text FROM unnest($1) x))', ARRAY[person]);
      DELETE FROM sessions WHERE user_id = person;
      DELETE FROM verifications WHERE value = person::text;
      BEGIN
        IF EXISTS (SELECT 1 FROM audit_logs WHERE actor_id = person) THEN
          RAISE EXCEPTION USING ERRCODE = '23503';
        END IF;
        snap := purge_take(snap, 'users', 'id = ANY ($1)', ARRAY[person]);
        removed := removed + 1;
      EXCEPTION WHEN foreign_key_violation OR restrict_violation THEN
        UPDATE users SET name = 'Pessoa removida', email = 'removido-' || id::text || '@invalido.local', image = NULL,
               banned = true, ban_reason = 'cliente excluido', last_login_at = NULL, updated_at = now()
         WHERE id = person;
        anonymized := anonymized + 1;
      END;
    END LOOP;
    DELETE FROM purge_marks WHERE txid = txid_current();

    IF p_dry THEN
      RAISE EXCEPTION USING ERRCODE = 'NXDRY';
    END IF;
    INSERT INTO purge_snapshots (kind, entity_id, actor_id, data, expires_at) VALUES ('client', p_client, p_actor, snap, now() + interval '14 days');
  EXCEPTION WHEN SQLSTATE 'NXDRY' THEN
    NULL; -- ensaio: o bloco inteiro e desfeito; sobram so as contagens
  END;

  RETURN jsonb_build_object('name', target.name, 'counts', purge_counts(snap), 'storageKeys', purge_storage_keys(snap),
                            'usersRemoved', removed, 'usersAnonymized', anonymized);
END
$$;

CREATE FUNCTION nexo_purge_subscription(p_subscription uuid, p_actor uuid, p_confirm text, p_dry boolean) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  sub subscriptions%ROWTYPE;
  client_name text;
  snap jsonb := '{}'::jsonb;
BEGIN
  PERFORM purge_assert_admin(p_actor);
  SELECT * INTO sub FROM subscriptions WHERE id = p_subscription FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'exclusao definitiva: assinatura inexistente' USING ERRCODE = 'P0002';
  END IF;
  SELECT name INTO client_name FROM clients WHERE id = sub.client_id;
  IF NOT p_dry AND btrim(COALESCE(p_confirm, '')) IS DISTINCT FROM btrim(client_name) THEN
    RAISE EXCEPTION 'exclusao definitiva: nome nao confere' USING ERRCODE = '22023';
  END IF;
  BEGIN
    INSERT INTO purge_marks (txid) VALUES (txid_current()) ON CONFLICT DO NOTHING;
    snap := purge_subscriptions(snap, ARRAY[p_subscription]);
    DELETE FROM purge_marks WHERE txid = txid_current();
    IF p_dry THEN
      RAISE EXCEPTION USING ERRCODE = 'NXDRY';
    END IF;
    INSERT INTO purge_snapshots (kind, entity_id, actor_id, data, expires_at) VALUES ('subscription', p_subscription, p_actor, snap, now() + interval '14 days');
  EXCEPTION WHEN SQLSTATE 'NXDRY' THEN
    NULL;
  END;
  RETURN jsonb_build_object('name', client_name, 'clientId', sub.client_id, 'counts', purge_counts(snap), 'storageKeys', purge_storage_keys(snap));
END
$$;

-- Plano: TODAS as versoes do mesmo codigo e todas as assinaturas feitas com elas, de qualquer cliente.
CREATE FUNCTION nexo_purge_plan(p_plan uuid, p_actor uuid, p_confirm text, p_dry boolean) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  plan_code text;
  plan_name text;
  plan_ids uuid[];
  sub_ids uuid[];
  affected jsonb;
  snap jsonb := '{}'::jsonb;
BEGIN
  PERFORM purge_assert_admin(p_actor);
  SELECT code INTO plan_code FROM service_plans WHERE id = p_plan;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'exclusao definitiva: plano inexistente' USING ERRCODE = 'P0002';
  END IF;
  PERFORM 1 FROM service_plans WHERE code = plan_code FOR UPDATE;
  plan_ids := ARRAY(SELECT id FROM service_plans WHERE code = plan_code);
  SELECT name INTO plan_name FROM service_plans WHERE code = plan_code ORDER BY version DESC LIMIT 1;
  IF NOT p_dry AND btrim(COALESCE(p_confirm, '')) IS DISTINCT FROM btrim(plan_name) THEN
    RAISE EXCEPTION 'exclusao definitiva: nome nao confere' USING ERRCODE = '22023';
  END IF;
  sub_ids := ARRAY(SELECT id FROM subscriptions WHERE plan_id = ANY (plan_ids));
  SELECT COALESCE(jsonb_agg(jsonb_build_object('name', c.name, 'subscriptions', n) ORDER BY c.name), '[]'::jsonb) INTO affected
    FROM (SELECT client_id, count(*) AS n FROM subscriptions WHERE id = ANY (sub_ids) GROUP BY client_id) s JOIN clients c ON c.id = s.client_id;
  BEGIN
    INSERT INTO purge_marks (txid) VALUES (txid_current()) ON CONFLICT DO NOTHING;
    snap := purge_subscriptions(snap, sub_ids);
    snap := purge_take(snap, 'service_plans', 'id = ANY ($1)', plan_ids);
    DELETE FROM purge_marks WHERE txid = txid_current();
    IF p_dry THEN
      RAISE EXCEPTION USING ERRCODE = 'NXDRY';
    END IF;
    INSERT INTO purge_snapshots (kind, entity_id, actor_id, data, expires_at) VALUES ('plan', p_plan, p_actor, snap, now() + interval '14 days');
  EXCEPTION WHEN SQLSTATE 'NXDRY' THEN
    NULL;
  END;
  RETURN jsonb_build_object('name', plan_name, 'code', plan_code, 'clients', affected, 'counts', purge_counts(snap), 'storageKeys', purge_storage_keys(snap));
END
$$;

-- Copias vencidas saem de vez (tarefa diaria). Nunca antes da hora: mesmo que o app peca uma data futura, vale o relogio do banco.
CREATE FUNCTION nexo_purge_expire(p_now timestamptz) RETURNS integer
  LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH d AS (DELETE FROM purge_snapshots WHERE expires_at < LEAST(p_now, now()) RETURNING 1) SELECT count(*)::integer FROM d
$$;

REVOKE ALL ON FUNCTION purge_take(jsonb, text, text, uuid[]), purge_assert_admin(uuid), purge_counts(jsonb), purge_keep_receipts(uuid[]),
  purge_subscriptions(jsonb, uuid[]), purge_storage_keys(jsonb),
  nexo_purge_client(uuid, uuid, text, boolean), nexo_purge_subscription(uuid, uuid, text, boolean), nexo_purge_plan(uuid, uuid, text, boolean),
  nexo_purge_expire(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION nexo_purge_client(uuid, uuid, text, boolean), nexo_purge_subscription(uuid, uuid, text, boolean),
  nexo_purge_plan(uuid, uuid, text, boolean), nexo_purge_expire(timestamptz) TO nexo_app;
