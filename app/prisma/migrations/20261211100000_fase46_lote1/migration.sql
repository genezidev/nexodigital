-- Fase 4.6, spec 0011, lote 1: o cliente decide o roteiro; melhoria compartilhada aparece antes de concluida.
-- Reversao: prisma/rollback/20261211100000_fase46_lote1.down.sql

-- 1) Decisao do cliente sobre o roteiro (uma vigente; o historico fica na auditoria e nos comentarios).
ALTER TABLE scripts ADD COLUMN client_decision text;
ALTER TABLE scripts ADD COLUMN client_decided_at timestamptz(3);
ALTER TABLE scripts ADD COLUMN client_decided_by uuid;
ALTER TABLE scripts ADD CONSTRAINT scripts_client_decision_check CHECK (
  (client_decision IS NULL AND client_decided_at IS NULL AND client_decided_by IS NULL)
  OR (client_decision IN ('APROVADO', 'AJUSTE') AND client_decided_at IS NOT NULL));
ALTER TABLE scripts ADD CONSTRAINT scripts_client_decided_by_fkey FOREIGN KEY (client_decided_by) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE;

-- O app nunca escreve a decisao direto (nem a agencia): so a funcao abaixo, que roda como dona. Reenviar ao cliente apaga a
-- decisao anterior.
CREATE FUNCTION scripts_decision_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF current_user = 'nexo_app' AND NEW.client_decision IS NOT NULL THEN
      RAISE EXCEPTION 'scripts: a decisao do cliente so pela funcao propria' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF current_user = 'nexo_app' AND (NEW.client_decision IS DISTINCT FROM OLD.client_decision
       OR NEW.client_decided_at IS DISTINCT FROM OLD.client_decided_at OR NEW.client_decided_by IS DISTINCT FROM OLD.client_decided_by) THEN
    RAISE EXCEPTION 'scripts: a decisao do cliente so pela funcao propria' USING ERRCODE = '42501';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('ENVIADO', 'AGUARDANDO_APROVACAO')
     AND NEW.client_decision IS NOT DISTINCT FROM OLD.client_decision THEN
    NEW.client_decision := NULL;
    NEW.client_decided_at := NULL;
    NEW.client_decided_by := NULL;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER scripts_decision_guard BEFORE INSERT OR UPDATE ON scripts FOR EACH ROW EXECUTE FUNCTION scripts_decision_guard();
ALTER TABLE scripts ENABLE ALWAYS TRIGGER scripts_decision_guard;

-- Devolve a situacao nova. So pessoa do cliente com direito de aprovar; quem e e qual cliente vem do contexto da transacao.
CREATE FUNCTION nexo_script_decide(p_script uuid, p_decision text) RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  s scripts%ROWTYPE;
  novo "ScriptStatus";
BEGIN
  IF app_audience() <> 'client' OR app_is_system() OR app_client_id() IS NULL OR NOT EXISTS (
       SELECT 1 FROM client_members m WHERE m.client_id = app_client_id() AND m.user_id = app_user_id() AND m.status = 'ACTIVE'
          AND (m.role = 'CLIENT_OWNER' OR (m.role = 'CLIENT_COLLABORATOR' AND 'content:approve' = ANY (m.permissions)))) THEN
    RAISE EXCEPTION 'nexo_script_decide: sem direito de aprovar' USING ERRCODE = '42501';
  END IF;
  IF p_decision NOT IN ('APROVADO', 'AJUSTE') THEN
    RAISE EXCEPTION 'nexo_script_decide: decisao invalida' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO s FROM scripts WHERE id = p_script AND client_id = app_client_id() FOR UPDATE;
  IF NOT FOUND OR s.status = 'RASCUNHO' THEN
    RETURN NULL;
  END IF;
  IF s.status = 'ENVIADO' AND s.client_decision IS DISTINCT FROM 'AJUSTE' THEN
    novo := CASE WHEN p_decision = 'APROVADO' THEN 'AGUARDANDO_GRAVACAO' ELSE 'ENVIADO' END::"ScriptStatus";
  ELSIF s.status = 'AGUARDANDO_APROVACAO' AND s.content_id IS NULL THEN
    novo := CASE WHEN p_decision = 'APROVADO' THEN 'FINALIZADO' ELSE 'EM_EDICAO' END::"ScriptStatus";
  ELSE
    RETURN 'INDISPONIVEL';
  END IF;
  UPDATE scripts SET status = novo, client_decision = p_decision, client_decided_at = now(), client_decided_by = app_user_id(), updated_at = now()
   WHERE id = s.id;
  RETURN novo::text;
END
$$;
REVOKE ALL ON FUNCTION nexo_script_decide(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION nexo_script_decide(uuid, text) TO nexo_app;

-- 2) Melhoria compartilhada aparece para o cliente em qualquer situacao, menos cancelada.
DROP POLICY improvements_select ON improvements;
CREATE POLICY improvements_select ON improvements FOR SELECT TO nexo_app
  USING (app_in_scope(client_id) AND (app_is_agency() OR app_is_system() OR (visibility = 'COMPARTILHADO' AND status <> 'CANCELADA')));

-- 3) Excluir UMA versao anterior de plano. A exclusao do plano inteiro continua em nexo_purge_plan. Versao com assinatura nao
--    sai por aqui (apagaria dados de cliente): devolve quantas sao, sem apagar nada.
CREATE FUNCTION nexo_purge_plan_version(p_plan uuid, p_actor uuid, p_confirm text, p_dry boolean) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  plan service_plans%ROWTYPE;
  subs integer;
  snap jsonb := '{}'::jsonb;
BEGIN
  PERFORM purge_assert_admin(p_actor);
  SELECT * INTO plan FROM service_plans WHERE id = p_plan;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'exclusao definitiva: plano inexistente' USING ERRCODE = 'P0002';
  END IF;
  PERFORM 1 FROM service_plans WHERE code = plan.code FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM service_plans WHERE code = plan.code AND version > plan.version) THEN
    RAISE EXCEPTION 'exclusao definitiva: so versao anterior' USING ERRCODE = '22023';
  END IF;
  SELECT count(*) INTO subs FROM subscriptions WHERE plan_id = p_plan;
  IF subs > 0 THEN
    RETURN jsonb_build_object('name', plan.name, 'code', plan.code, 'blocked', subs, 'counts', '{}'::jsonb, 'storageKeys', '[]'::jsonb);
  END IF;
  IF NOT p_dry AND btrim(COALESCE(p_confirm, '')) IS DISTINCT FROM btrim(plan.name) THEN
    RAISE EXCEPTION 'exclusao definitiva: nome nao confere' USING ERRCODE = '22023';
  END IF;
  BEGIN
    INSERT INTO purge_marks (txid) VALUES (txid_current()) ON CONFLICT DO NOTHING;
    snap := purge_take(snap, 'service_plans', 'id = ANY ($1)', ARRAY[p_plan]);
    DELETE FROM purge_marks WHERE txid = txid_current();
    IF p_dry THEN
      RAISE EXCEPTION USING ERRCODE = 'NXDRY';
    END IF;
    INSERT INTO purge_snapshots (kind, entity_id, actor_id, data, expires_at) VALUES ('plan', p_plan, p_actor, snap, now() + interval '14 days');
  EXCEPTION WHEN SQLSTATE 'NXDRY' THEN
    NULL;
  END;
  RETURN jsonb_build_object('name', plan.name, 'code', plan.code, 'blocked', 0, 'counts', purge_counts(snap), 'storageKeys', '[]'::jsonb);
END
$$;
REVOKE ALL ON FUNCTION nexo_purge_plan_version(uuid, uuid, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION nexo_purge_plan_version(uuid, uuid, text, boolean) TO nexo_app;

-- 4) Quem recebeu o ultimo envio de um lembrete. A agencia nao le o sino dos outros: esta funcao entrega so nome, leitura e a
--    situacao do envio ao aparelho, so de lembretes do cliente do contexto.
CREATE FUNCTION nexo_reminder_deliveries(p_ids uuid[])
  RETURNS TABLE (reminder_id uuid, person text, read_at timestamptz, push text)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT app_is_agency() OR app_client_id() IS NULL OR NOT app_in_scope(app_client_id()) THEN
    RAISE EXCEPTION 'nexo_reminder_deliveries: so a agencia' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT r.id, u.name::text, n.read_at::timestamptz, o.status::text
      FROM scheduled_reminders r
      JOIN notifications n ON n.client_id = r.client_id AND n.entity_type = 'reminder' AND n.entity_id::text = r.id::text
       AND n.dedup_key = (SELECT x.dedup_key FROM notifications x WHERE x.client_id = r.client_id AND x.entity_type = 'reminder'
                             AND x.entity_id::text = r.id::text ORDER BY x.created_at DESC LIMIT 1)
      JOIN users u ON u.id = n.user_id
      LEFT JOIN push_outbox o ON o.notification_id = n.id
     WHERE r.id = ANY (p_ids) AND r.client_id = app_client_id()
     ORDER BY u.name;
END
$$;
REVOKE ALL ON FUNCTION nexo_reminder_deliveries(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION nexo_reminder_deliveries(uuid[]) TO nexo_app;

-- 5) Avisos da decisao do roteiro para a agencia.
ALTER TABLE notifications DROP CONSTRAINT notifications_values_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_values_check CHECK (
  "type" IN ('CONTENT_SENT_FOR_APPROVAL', 'CONTENT_APPROVED', 'CONTENT_CHANGES_REQUESTED', 'COMMENT_ADDED',
             'SCRIPT_SENT', 'SCRIPT_AWAITING_APPROVAL', 'RECORDING_SUBMITTED', 'RECORDING_RERECORD_REQUESTED', 'INVITATION_ACCEPTED',
             'INVOICE_ISSUED', 'PAYMENT_RECORDED', 'REPORT_PUBLISHED', 'CONTRACT_SHARED',
             'INVOICE_DUE_SOON', 'INVOICE_OVERDUE', 'IMPROVEMENT_SHARED', 'MEETING_SHARED', 'REMINDER', 'APPROVAL_PENDING', 'RECORDING_PENDING', 'MEETING_TOMORROW', 'CYCLE_ENDING', 'SECURITY_ALERT',
             'SCRIPT_APPROVED', 'SCRIPT_CHANGES_REQUESTED')
  AND char_length(btrim("title")) BETWEEN 1 AND 160
  AND ("detail" IS NULL OR char_length("detail") <= 200)
  AND char_length("client_name") BETWEEN 1 AND 120
  AND char_length("href") BETWEEN 2 AND 300
  AND "href" ~ '^/[A-Za-z0-9/_?=&.%-]*$' AND "href" !~ '^//');
