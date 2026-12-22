-- Volta a 20261225100000_fase47_ideias. APAGA o banco de ideias; faca backup antes.
BEGIN;
CREATE OR REPLACE FUNCTION nexo_purge_client(p_client uuid, p_actor uuid, p_confirm text, p_dry boolean) RETURNS jsonb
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
DROP TABLE content_ideas;
DELETE FROM _prisma_migrations WHERE migration_name = '20261225100000_fase47_ideias';
COMMIT;
