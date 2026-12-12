-- Fase 4.6, spec 0011, lote 2: excluir de vez lembrete, reuniao, melhoria, numero de indicador, numero de link, pagina e botao de
-- link, cobranca e contrato. Mesmo caminho seguro da exclusao de cliente e plano: o app continua SEM DELETE nessas tabelas; so
-- esta funcao (SECURITY DEFINER, so ADMIN) apaga e guarda a copia por 14 dias, ilegivel para o app.
-- Reversao: prisma/rollback/20261212100000_fase46_lote2.down.sql

ALTER TABLE purge_snapshots DROP CONSTRAINT purge_snapshots_kind_check;
ALTER TABLE purge_snapshots ADD CONSTRAINT purge_snapshots_kind_check CHECK (kind IN ('client', 'plan', 'subscription', 'item'));

-- Avisos do sino (e e-mails deles) que apontavam para o que saiu: sem isso o link do aviso levaria a uma pagina inexistente.
CREATE FUNCTION purge_take_notices(snap jsonb, p_client uuid, p_ids uuid[]) RETURNS jsonb
  LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  notice_ids uuid[];
BEGIN
  notice_ids := ARRAY(SELECT id FROM notifications WHERE client_id = p_client AND entity_id = ANY (p_ids::text[]));
  snap := purge_take(snap, 'email_outbox', 'notification_id = ANY ($1)', notice_ids);
  RETURN purge_take(snap, 'notifications', 'id = ANY ($1)', notice_ids);
END
$$;

CREATE FUNCTION nexo_purge_item(p_kind text, p_client uuid, p_id uuid, p_actor uuid, p_confirm text, p_dry boolean) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  snap jsonb := '{}'::jsonb;
  label text;
  typed boolean := false;
  chain uuid[];
  r record;
BEGIN
  PERFORM purge_assert_admin(p_actor);

  -- Acha o item DENTRO do cliente da tela (outro cliente = inexistente) e diz se pede a palavra digitada.
  IF p_kind = 'reminder' THEN
    SELECT title INTO label FROM scheduled_reminders WHERE id = p_id AND client_id = p_client FOR UPDATE;
  ELSIF p_kind = 'meeting' THEN
    SELECT title INTO label FROM meetings WHERE id = p_id AND client_id = p_client FOR UPDATE;
  ELSIF p_kind = 'improvement' THEN
    SELECT title INTO label FROM improvements WHERE id = p_id AND client_id = p_client FOR UPDATE;
  ELSIF p_kind = 'metric' THEN
    SELECT metric_key || ' ' || period_start::text INTO label FROM metric_snapshots WHERE id = p_id AND client_id = p_client FOR UPDATE;
  ELSIF p_kind = 'link_metric' THEN
    SELECT metric_key || ' ' || period_start::text INTO label FROM link_metrics WHERE id = p_id AND client_id = p_client FOR UPDATE;
  ELSIF p_kind = 'link_page' THEN
    SELECT title INTO label FROM link_pages WHERE id = p_id AND client_id = p_client FOR UPDATE;
  ELSIF p_kind = 'link_button' THEN
    SELECT link_buttons.label INTO label FROM link_buttons WHERE id = p_id AND client_id = p_client FOR UPDATE;
  ELSIF p_kind = 'invoice' THEN
    SELECT description INTO label FROM invoices WHERE id = p_id AND client_id = p_client FOR UPDATE;
    typed := EXISTS (SELECT 1 FROM payments WHERE invoice_id = p_id);
  ELSIF p_kind = 'contract' THEN
    SELECT title INTO label FROM contracts WHERE id = p_id AND client_id = p_client FOR UPDATE;
    typed := EXISTS (SELECT 1 FROM contracts WHERE id = p_id AND (status <> 'RASCUNHO' OR visibility = 'COMPARTILHADO'));
  ELSE
    RAISE EXCEPTION 'exclusao definitiva: tipo invalido' USING ERRCODE = '22023';
  END IF;
  IF label IS NULL THEN
    RAISE EXCEPTION 'exclusao definitiva: item inexistente' USING ERRCODE = 'P0002';
  END IF;
  IF NOT p_dry AND typed AND btrim(COALESCE(p_confirm, '')) IS DISTINCT FROM 'EXCLUIR' THEN
    RAISE EXCEPTION 'exclusao definitiva: palavra nao confere' USING ERRCODE = '22023';
  END IF;

  BEGIN
    INSERT INTO purge_marks (txid) VALUES (txid_current()) ON CONFLICT DO NOTHING;

    IF p_kind = 'reminder' THEN
      snap := purge_take_notices(snap, p_client, ARRAY[p_id]);
      snap := purge_take(snap, 'scheduled_reminders', 'id = ANY ($1)', ARRAY[p_id]);

    ELSIF p_kind = 'meeting' THEN
      snap := purge_take_notices(snap, p_client, ARRAY[p_id] || ARRAY(SELECT id FROM meeting_tasks WHERE meeting_id = p_id));
      snap := purge_take(snap, 'meeting_tasks', 'meeting_id = ANY ($1)', ARRAY[p_id]);
      snap := purge_take(snap, 'meeting_decisions', 'meeting_id = ANY ($1)', ARRAY[p_id]);
      snap := purge_take(snap, 'meetings', 'id = ANY ($1)', ARRAY[p_id]);

    ELSIF p_kind = 'improvement' THEN
      snap := purge_take_notices(snap, p_client, ARRAY[p_id] || ARRAY(SELECT id FROM improvement_evidence WHERE improvement_id = p_id));
      snap := purge_take(snap, 'improvement_evidence', 'improvement_id = ANY ($1)', ARRAY[p_id]);
      snap := purge_take(snap, 'improvements', 'id = ANY ($1)', ARRAY[p_id]);

    ELSIF p_kind = 'metric' THEN
      -- O numero e todas as correcoes dele (a cadeia inteira): sobe ate a primeira leitura e desce por todas as revisoes.
      chain := ARRAY(
        WITH RECURSIVE up AS (
          SELECT id, supersedes_id FROM metric_snapshots WHERE id = p_id AND client_id = p_client
          UNION ALL
          SELECT m.id, m.supersedes_id FROM metric_snapshots m JOIN up ON m.id = up.supersedes_id AND m.client_id = p_client),
        down AS (
          SELECT id FROM up WHERE supersedes_id IS NULL
          UNION ALL
          SELECT m.id FROM metric_snapshots m JOIN down d ON m.supersedes_id = d.id AND m.client_id = p_client)
        SELECT id FROM down);
      snap := purge_take_notices(snap, p_client, chain);
      FOR r IN SELECT id FROM metric_snapshots WHERE id = ANY (chain) ORDER BY revision DESC LOOP
        snap := purge_take(snap, 'metric_snapshots', 'id = ANY ($1)', ARRAY[r.id]);
      END LOOP;

    ELSIF p_kind = 'link_metric' THEN
      chain := ARRAY(
        WITH RECURSIVE up AS (
          SELECT id, supersedes_id FROM link_metrics WHERE id = p_id AND client_id = p_client
          UNION ALL
          SELECT m.id, m.supersedes_id FROM link_metrics m JOIN up ON m.id = up.supersedes_id AND m.client_id = p_client),
        down AS (
          SELECT id FROM up WHERE supersedes_id IS NULL
          UNION ALL
          SELECT m.id FROM link_metrics m JOIN down d ON m.supersedes_id = d.id AND m.client_id = p_client)
        SELECT id FROM down);
      snap := purge_take_notices(snap, p_client, chain);
      FOR r IN SELECT id FROM link_metrics WHERE id = ANY (chain) ORDER BY revision DESC LOOP
        snap := purge_take(snap, 'link_metrics', 'id = ANY ($1)', ARRAY[r.id]);
      END LOOP;

    ELSIF p_kind = 'link_button' THEN
      snap := purge_take_notices(snap, p_client, ARRAY[p_id]);
      FOR r IN SELECT id FROM link_metrics WHERE button_id = p_id AND client_id = p_client ORDER BY revision DESC LOOP
        snap := purge_take(snap, 'link_metrics', 'id = ANY ($1)', ARRAY[r.id]);
      END LOOP;
      snap := purge_take(snap, 'link_buttons', 'id = ANY ($1)', ARRAY[p_id]);

    ELSIF p_kind = 'link_page' THEN
      snap := purge_take_notices(snap, p_client, ARRAY[p_id] || ARRAY(SELECT id FROM link_buttons WHERE page_id = p_id));
      FOR r IN SELECT id FROM link_metrics WHERE page_id = p_id AND client_id = p_client ORDER BY revision DESC LOOP
        snap := purge_take(snap, 'link_metrics', 'id = ANY ($1)', ARRAY[r.id]);
      END LOOP;
      snap := purge_take(snap, 'link_buttons', 'page_id = ANY ($1)', ARRAY[p_id]);
      snap := purge_take(snap, 'link_pages', 'id = ANY ($1)', ARRAY[p_id]);

    ELSIF p_kind = 'invoice' THEN
      -- Numero de recibo ja emitido nunca volta a ser usado.
      PERFORM purge_keep_receipts(ARRAY[p_id]);
      snap := purge_take_notices(snap, p_client, ARRAY[p_id] || ARRAY(SELECT id FROM payments WHERE invoice_id = p_id));
      -- Estornos primeiro: apontam para o pagamento que desfazem.
      FOR r IN SELECT id FROM payments WHERE invoice_id = p_id ORDER BY (reversal_of_id IS NULL), created_at DESC LOOP
        snap := purge_take(snap, 'payments', 'id = ANY ($1)', ARRAY[r.id]);
      END LOOP;
      snap := purge_take(snap, 'invoice_internal', 'invoice_id = ANY ($1)', ARRAY[p_id]);
      snap := purge_take(snap, 'invoices', 'id = ANY ($1)', ARRAY[p_id]);

    ELSE
      snap := purge_take_notices(snap, p_client, ARRAY[p_id] || ARRAY(SELECT id FROM contract_versions WHERE contract_id = p_id));
      snap := purge_take(snap, 'contract_versions', 'contract_id = ANY ($1)', ARRAY[p_id]);
      snap := purge_take(snap, 'contracts', 'id = ANY ($1)', ARRAY[p_id]);
    END IF;

    DELETE FROM purge_marks WHERE txid = txid_current();
    IF p_dry THEN
      RAISE EXCEPTION USING ERRCODE = 'NXDRY';
    END IF;
    INSERT INTO purge_snapshots (kind, entity_id, actor_id, data, expires_at) VALUES ('item', p_id, p_actor, snap, now() + interval '14 days');
  EXCEPTION WHEN SQLSTATE 'NXDRY' THEN
    NULL; -- ensaio: o bloco inteiro e desfeito; sobram so as contagens
  END;

  RETURN jsonb_build_object('name', label, 'kind', p_kind, 'typed', typed, 'counts', purge_counts(snap), 'storageKeys', '[]'::jsonb);
END
$$;
REVOKE ALL ON FUNCTION nexo_purge_item(text, uuid, uuid, uuid, text, boolean), purge_take_notices(jsonb, uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION nexo_purge_item(text, uuid, uuid, uuid, text, boolean) TO nexo_app;
