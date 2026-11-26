-- Desfaz 20261127100000_fase3_financeiro_contratos_relatorios. Rodar com o dono do banco, so em dev/teste.
-- Em producao, a volta e restaurar o backup tirado antes da migration (playbook/vps.md). Apaga TODAS as cobrancas,
-- pagamentos, contratos, relatorios e os dados de PIX/recibo da agencia.
-- Apos rodar, apague a linha desta migration em _prisma_migrations para poder reaplicar.
-- Volta o sino ao conjunto de tipos e publicos da migration anterior (20261126100000).
DELETE FROM notifications WHERE type IN ('INVOICE_ISSUED', 'PAYMENT_RECORDED', 'REPORT_PUBLISHED', 'CONTRACT_SHARED');
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_values_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_values_check CHECK (
  "type" IN ('CONTENT_SENT_FOR_APPROVAL', 'CONTENT_APPROVED', 'CONTENT_CHANGES_REQUESTED', 'COMMENT_ADDED',
             'SCRIPT_SENT', 'SCRIPT_AWAITING_APPROVAL', 'RECORDING_SUBMITTED', 'RECORDING_RERECORD_REQUESTED', 'INVITATION_ACCEPTED')
  AND char_length(btrim("title")) BETWEEN 1 AND 160
  AND ("detail" IS NULL OR char_length("detail") <= 200)
  AND char_length("client_name") BETWEEN 1 AND 120
  AND char_length("href") BETWEEN 2 AND 300
  AND "href" ~ '^/[A-Za-z0-9/_?=&.%-]*$' AND "href" !~ '^//');
CREATE OR REPLACE FUNCTION notification_recipients(p_client_id uuid, p_audience text)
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

-- Tabelas primeiro: elas levam junto as politicas e os gatilhos que dependem das funcoes.
DROP POLICY IF EXISTS reports_select ON reports; -- depende de report_versions
DROP TABLE IF EXISTS report_versions;
DROP TABLE IF EXISTS reports;
DROP TABLE IF EXISTS contract_versions;
DROP TABLE IF EXISTS contracts;
DROP TABLE IF EXISTS payments;
DROP TABLE IF EXISTS invoice_internal;
DROP TABLE IF EXISTS invoices;
DROP TABLE IF EXISTS agency_settings;

DROP FUNCTION IF EXISTS report_versions_guard();
DROP FUNCTION IF EXISTS contracts_guard();
DROP FUNCTION IF EXISTS contract_versions_guard();
DROP FUNCTION IF EXISTS invoices_guard();
DROP FUNCTION IF EXISTS payments_guard();
DROP FUNCTION IF EXISTS agency_payment_info();
DROP FUNCTION IF EXISTS app_finance_reader(uuid);
DROP FUNCTION IF EXISTS app_admin_or_system(uuid);
DROP FUNCTION IF EXISTS app_staff_finance_read(uuid);
DROP TYPE IF EXISTS "ReportStatus";
DROP TYPE IF EXISTS "ReportKind";
DROP TYPE IF EXISTS "ContractStatus";
DROP TYPE IF EXISTS "PaymentMethod";
DROP TYPE IF EXISTS "PaymentKind";
DROP TYPE IF EXISTS "InvoiceKind";
DROP TYPE IF EXISTS "InvoiceStatus";
