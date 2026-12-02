-- Volta da migration 20261204100000_fase45_exclusao. ATENCAO: apaga as copias guardadas em purge_snapshots; o que ja foi excluido nao volta por aqui.
DROP FUNCTION nexo_purge_expire(timestamptz);
DROP FUNCTION nexo_purge_plan(uuid, uuid, text, boolean);
DROP FUNCTION nexo_purge_subscription(uuid, uuid, text, boolean);
DROP FUNCTION nexo_purge_client(uuid, uuid, text, boolean);
DROP FUNCTION purge_storage_keys(jsonb);
DROP FUNCTION purge_subscriptions(jsonb, uuid[]);
DROP FUNCTION purge_keep_receipts(uuid[]);
DROP FUNCTION purge_counts(jsonb);
DROP FUNCTION purge_assert_admin(uuid);
DROP FUNCTION purge_take(jsonb, text, text, uuid[]);

REVOKE UPDATE (name, monthly_amount_cents, monthly_quota, revisions_per_piece, approval_deadline_business_days, scope, exclusions) ON service_plans FROM nexo_app;
CREATE OR REPLACE FUNCTION service_plans_guard() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'service_plans: plano publicado nao e apagado' USING ERRCODE = '42501';
  END IF;
  IF (to_jsonb(NEW) - 'active') IS DISTINCT FROM (to_jsonb(OLD) - 'active') THEN
    RAISE EXCEPTION 'service_plans: plano publicado nao e editado; crie uma nova versao' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;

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
    NEW.receipt_seq := COALESCE((SELECT MAX(receipt_seq) FROM payments WHERE receipt_year = yr), 0) + 1;
  ELSE
    SELECT * INTO orig FROM payments WHERE id = NEW.reversal_of_id AND client_id = NEW.client_id;
    IF NOT FOUND OR orig.kind <> 'PAGAMENTO' OR orig.invoice_id <> NEW.invoice_id OR orig.amount_cents <> NEW.amount_cents THEN
      RAISE EXCEPTION 'payments: estorno precisa ser do mesmo pagamento (mesma cobranca e mesmo valor)' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER service_plans_guard ON service_plans;
CREATE TRIGGER service_plans_guard BEFORE UPDATE OR DELETE ON service_plans
  FOR EACH ROW EXECUTE FUNCTION service_plans_guard();
ALTER TABLE service_plans ENABLE ALWAYS TRIGGER service_plans_guard;
DROP TRIGGER content_versions_guard ON content_versions;
CREATE TRIGGER content_versions_guard BEFORE INSERT OR UPDATE OR DELETE ON content_versions
  FOR EACH ROW EXECUTE FUNCTION content_versions_guard();
ALTER TABLE content_versions ENABLE ALWAYS TRIGGER content_versions_guard;
DROP TRIGGER approvals_guard ON approvals;
CREATE TRIGGER approvals_guard BEFORE INSERT OR UPDATE OR DELETE ON approvals
  FOR EACH ROW EXECUTE FUNCTION approvals_guard();
ALTER TABLE approvals ENABLE ALWAYS TRIGGER approvals_guard;
DROP TRIGGER comments_guard ON comments;
CREATE TRIGGER comments_guard BEFORE INSERT OR UPDATE OR DELETE ON comments
  FOR EACH ROW EXECUTE FUNCTION comments_guard();
ALTER TABLE comments ENABLE ALWAYS TRIGGER comments_guard;
DROP TRIGGER asset_links_guard ON asset_links;
CREATE TRIGGER asset_links_guard BEFORE INSERT OR UPDATE OR DELETE ON asset_links
  FOR EACH ROW EXECUTE FUNCTION asset_links_guard();
ALTER TABLE asset_links ENABLE ALWAYS TRIGGER asset_links_guard;
DROP TRIGGER media_links_guard ON media_links;
CREATE TRIGGER media_links_guard BEFORE INSERT OR DELETE ON media_links
  FOR EACH ROW EXECUTE FUNCTION media_links_guard();
ALTER TABLE media_links ENABLE ALWAYS TRIGGER media_links_guard;
DROP TRIGGER payments_guard ON payments;
CREATE TRIGGER payments_guard BEFORE INSERT OR UPDATE OR DELETE ON payments
  FOR EACH ROW EXECUTE FUNCTION payments_guard();
ALTER TABLE payments ENABLE ALWAYS TRIGGER payments_guard;
DROP TRIGGER invoices_guard ON invoices;
CREATE TRIGGER invoices_guard BEFORE UPDATE OR DELETE ON invoices
  FOR EACH ROW EXECUTE FUNCTION invoices_guard();
ALTER TABLE invoices ENABLE ALWAYS TRIGGER invoices_guard;
DROP TRIGGER contract_versions_guard ON contract_versions;
CREATE TRIGGER contract_versions_guard BEFORE UPDATE OR DELETE ON contract_versions
  FOR EACH ROW EXECUTE FUNCTION contract_versions_guard();
ALTER TABLE contract_versions ENABLE ALWAYS TRIGGER contract_versions_guard;
DROP TRIGGER contracts_guard ON contracts;
CREATE TRIGGER contracts_guard BEFORE UPDATE OR DELETE ON contracts
  FOR EACH ROW EXECUTE FUNCTION contracts_guard();
ALTER TABLE contracts ENABLE ALWAYS TRIGGER contracts_guard;
DROP TRIGGER report_versions_guard ON report_versions;
CREATE TRIGGER report_versions_guard BEFORE INSERT OR UPDATE OR DELETE ON report_versions
  FOR EACH ROW EXECUTE FUNCTION report_versions_guard();
ALTER TABLE report_versions ENABLE ALWAYS TRIGGER report_versions_guard;

DROP TRIGGER audit_logs_no_delete ON audit_logs;
DROP TRIGGER audit_logs_no_change ON audit_logs;
CREATE TRIGGER audit_logs_no_change BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION audit_logs_immutable();
ALTER TABLE audit_logs ENABLE ALWAYS TRIGGER audit_logs_no_change;

DROP FUNCTION nexo_purging();
DROP TABLE receipt_counters;
DROP TABLE purge_snapshots;
DROP TABLE purge_marks;
DELETE FROM _prisma_migrations WHERE migration_name = '20261204100000_fase45_exclusao';
