-- Fase 3 (spec 0004, D-0029): financeiro (cobrancas, pagamentos, dados da agencia para PIX e recibo), contratos e relatorios.
-- Parte 1: tabelas, tipos, indices e chaves (gerado a partir do schema). Parte 2: regras no banco, GRANT e RLS (abaixo).

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('RASCUNHO', 'ABERTA', 'CANCELADA');

-- CreateEnum
CREATE TYPE "InvoiceKind" AS ENUM ('MENSALIDADE', 'AVULSA');

-- CreateEnum
CREATE TYPE "PaymentKind" AS ENUM ('PAGAMENTO', 'ESTORNO');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('PIX', 'BOLETO', 'TRANSFERENCIA', 'DINHEIRO', 'CARTAO', 'OUTRO');

-- CreateEnum
CREATE TYPE "ContractStatus" AS ENUM ('RASCUNHO', 'ENVIADO', 'ASSINADO', 'ENCERRADO');

-- CreateEnum
CREATE TYPE "ReportKind" AS ENUM ('AUDITORIA_INICIAL', 'MENSAL', 'OUTRO');

-- CreateEnum
CREATE TYPE "ReportStatus" AS ENUM ('RASCUNHO', 'PUBLICADA', 'SUBSTITUIDA');

-- CreateTable
CREATE TABLE "agency_settings" (
    "id" TEXT NOT NULL DEFAULT 'agency',
    "legal_name" TEXT,
    "document" TEXT,
    "city" TEXT,
    "pix_key_type" TEXT,
    "pix_key" TEXT,
    "pix_beneficiary" TEXT,
    "pix_city" TEXT,
    "updated_by_id" UUID,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agency_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoices" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "client_id" UUID NOT NULL,
    "subscription_id" UUID,
    "kind" "InvoiceKind" NOT NULL DEFAULT 'AVULSA',
    "competence_year" INTEGER NOT NULL,
    "competence_month" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "due_on" DATE NOT NULL,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'RASCUNHO',
    "boleto_url" TEXT,
    "pix_enabled" BOOLEAN NOT NULL DEFAULT true,
    "shared_note" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "issued_at" TIMESTAMPTZ(3),
    "cancelled_at" TIMESTAMPTZ(3),
    "cancel_reason" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_internal" (
    "invoice_id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "note" TEXT NOT NULL,
    "updated_by_id" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoice_internal_pkey" PRIMARY KEY ("invoice_id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "client_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "kind" "PaymentKind" NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "paid_on" DATE,
    "method" "PaymentMethod",
    "reference" TEXT,
    "evidence_url" TEXT,
    "reversal_of_id" UUID,
    "reversal_reason" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "receipt_year" INTEGER,
    "receipt_seq" INTEGER,
    "actor_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contracts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "client_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "status" "ContractStatus" NOT NULL DEFAULT 'RASCUNHO',
    "visibility" "Visibility" NOT NULL DEFAULT 'INTERNO',
    "starts_on" DATE,
    "ends_on" DATE,
    "signing_url" TEXT,
    "signed_on" DATE,
    "signed_by" TEXT,
    "signed_evidence_url" TEXT,
    "current_version_id" UUID,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contracts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_versions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "client_id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "document_url" TEXT NOT NULL,
    "note" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reports" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "client_id" UUID NOT NULL,
    "kind" "ReportKind" NOT NULL,
    "title" TEXT NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "report_versions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "client_id" UUID NOT NULL,
    "report_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "status" "ReportStatus" NOT NULL DEFAULT 'RASCUNHO',
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "summary" TEXT NOT NULL,
    "highlights" TEXT,
    "limitations" TEXT,
    "learnings" TEXT,
    "next_steps" TEXT,
    "document_url" TEXT,
    "delivery_snapshot" JSONB,
    "published_at" TIMESTAMPTZ(3),
    "published_by_id" UUID,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "report_versions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "invoices_client_id_status_due_on_idx" ON "invoices"("client_id", "status", "due_on");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_client_id_id_key" ON "invoices"("client_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_client_id_idempotency_key_key" ON "invoices"("client_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_internal_client_id_invoice_id_key" ON "invoice_internal"("client_id", "invoice_id");

-- CreateIndex
CREATE INDEX "payments_client_id_invoice_id_idx" ON "payments"("client_id", "invoice_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_client_id_id_key" ON "payments"("client_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_client_id_idempotency_key_key" ON "payments"("client_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "payments_receipt_year_receipt_seq_key" ON "payments"("receipt_year", "receipt_seq");

-- CreateIndex
CREATE UNIQUE INDEX "payments_reversal_of_id_key" ON "payments"("reversal_of_id");

-- CreateIndex
CREATE INDEX "contracts_client_id_status_idx" ON "contracts"("client_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "contracts_client_id_id_key" ON "contracts"("client_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "contract_versions_client_id_id_key" ON "contract_versions"("client_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "contract_versions_contract_id_number_key" ON "contract_versions"("contract_id", "number");

-- CreateIndex
CREATE INDEX "reports_client_id_kind_idx" ON "reports"("client_id", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "reports_client_id_id_key" ON "reports"("client_id", "id");

-- CreateIndex
CREATE INDEX "report_versions_client_id_status_idx" ON "report_versions"("client_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "report_versions_client_id_id_key" ON "report_versions"("client_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "report_versions_report_id_number_key" ON "report_versions"("report_id", "number");

-- AddForeignKey
ALTER TABLE "agency_settings" ADD CONSTRAINT "agency_settings_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_client_id_subscription_id_fkey" FOREIGN KEY ("client_id", "subscription_id") REFERENCES "subscriptions"("client_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_internal" ADD CONSTRAINT "invoice_internal_client_id_invoice_id_fkey" FOREIGN KEY ("client_id", "invoice_id") REFERENCES "invoices"("client_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_internal" ADD CONSTRAINT "invoice_internal_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_client_id_invoice_id_fkey" FOREIGN KEY ("client_id", "invoice_id") REFERENCES "invoices"("client_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_client_id_reversal_of_id_fkey" FOREIGN KEY ("client_id", "reversal_of_id") REFERENCES "payments"("client_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_versions" ADD CONSTRAINT "contract_versions_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_versions" ADD CONSTRAINT "contract_versions_client_id_contract_id_fkey" FOREIGN KEY ("client_id", "contract_id") REFERENCES "contracts"("client_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_versions" ADD CONSTRAINT "contract_versions_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_versions" ADD CONSTRAINT "report_versions_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_versions" ADD CONSTRAINT "report_versions_client_id_report_id_fkey" FOREIGN KEY ("client_id", "report_id") REFERENCES "reports"("client_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_versions" ADD CONSTRAINT "report_versions_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_versions" ADD CONSTRAINT "report_versions_published_by_id_fkey" FOREIGN KEY ("published_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- =====================================================================================================================
-- Fase 3, parte 2: CHECKs, indices, funcoes de quem le, gatilhos, GRANT e RLS (spec 0004, D-0029).
-- GRANT e RLS sao camadas diferentes (playbook/licoes-de-producao.md): as duas estao neste arquivo.
-- Dinheiro: pagamento e IMUTAVEL (estorno e uma linha nova); soma liquida nunca passa do valor; situacao PARCIAL/PAGA
-- e derivada. Relatorio PUBLICADO e retrato imutavel. Contrato ASSINADO exige evidencia.
-- Reversao: prisma/rollback/20261127100000_fase3_financeiro_contratos_relatorios.down.sql
-- =====================================================================================================================

-- ---------- 1) Valores seguros (o banco recusa mesmo se o codigo errar) ----------
ALTER TABLE "agency_settings" ADD CONSTRAINT "agency_settings_values_check" CHECK (
  "id" = 'agency'
  AND ("legal_name" IS NULL OR char_length("legal_name") BETWEEN 2 AND 120)
  AND ("document" IS NULL OR char_length("document") BETWEEN 5 AND 30)
  AND ("city" IS NULL OR char_length("city") BETWEEN 2 AND 60)
  AND ("pix_key_type" IS NULL OR "pix_key_type" IN ('CPF_CNPJ', 'EMAIL', 'TELEFONE', 'ALEATORIA'))
  AND (("pix_key_type" IS NULL AND "pix_key" IS NULL AND "pix_beneficiary" IS NULL AND "pix_city" IS NULL)
    OR ("pix_key_type" IS NOT NULL AND "pix_key" IS NOT NULL AND "pix_beneficiary" IS NOT NULL AND "pix_city" IS NOT NULL))
  AND ("pix_key" IS NULL OR char_length("pix_key") BETWEEN 5 AND 77)
  AND ("pix_beneficiary" IS NULL OR "pix_beneficiary" ~ '^[A-Za-z0-9 .-]{1,25}$')
  AND ("pix_city" IS NULL OR "pix_city" ~ '^[A-Za-z0-9 .-]{1,15}$'));

ALTER TABLE "invoices" ADD CONSTRAINT "invoices_values_check" CHECK (
  "amount_cents" BETWEEN 1 AND 100000000
  AND "competence_month" BETWEEN 1 AND 12 AND "competence_year" BETWEEN 2020 AND 2100
  AND char_length(btrim("description")) BETWEEN 1 AND 200
  AND ("shared_note" IS NULL OR char_length("shared_note") <= 1000)
  AND char_length("idempotency_key") BETWEEN 8 AND 80
  AND ("kind" <> 'MENSALIDADE' OR "subscription_id" IS NOT NULL)
  AND ("boleto_url" IS NULL OR ("boleto_url" ~ '^https://[^[:space:]]{4,}$' AND char_length("boleto_url") <= 2000 AND "boleto_url" !~ '^https://[^/]*@'))
  AND ("status" <> 'ABERTA' OR "issued_at" IS NOT NULL)
  AND ("status" <> 'CANCELADA' OR ("cancelled_at" IS NOT NULL AND "cancel_reason" IS NOT NULL AND char_length(btrim("cancel_reason")) >= 10)));

-- Uma mensalidade por assinatura e competencia (cancelada libera o mes para refazer).
CREATE UNIQUE INDEX "invoices_mensalidade_unique" ON "invoices"("subscription_id", "competence_year", "competence_month")
  WHERE "kind" = 'MENSALIDADE' AND "status" <> 'CANCELADA';

ALTER TABLE "invoice_internal" ADD CONSTRAINT "invoice_internal_values_check" CHECK (char_length("note") BETWEEN 1 AND 2000);

ALTER TABLE "payments" ADD CONSTRAINT "payments_values_check" CHECK (
  "amount_cents" BETWEEN 1 AND 100000000
  AND char_length("idempotency_key") BETWEEN 8 AND 80
  AND ("reference" IS NULL OR char_length("reference") <= 200)
  AND ("evidence_url" IS NULL OR ("evidence_url" ~ '^https://[^[:space:]]{4,}$' AND char_length("evidence_url") <= 2000 AND "evidence_url" !~ '^https://[^/]*@'))
  AND (
    ("kind" = 'PAGAMENTO' AND "reversal_of_id" IS NULL AND "reversal_reason" IS NULL AND "method" IS NOT NULL AND "paid_on" IS NOT NULL)
    OR ("kind" = 'ESTORNO' AND "reversal_of_id" IS NOT NULL AND "reversal_reason" IS NOT NULL AND char_length(btrim("reversal_reason")) >= 10
        AND "method" IS NULL AND "paid_on" IS NULL))
  AND (("kind" = 'PAGAMENTO') = ("receipt_seq" IS NOT NULL AND "receipt_year" IS NOT NULL)));

ALTER TABLE "contracts" ADD CONSTRAINT "contracts_values_check" CHECK (
  char_length(btrim("title")) BETWEEN 1 AND 160
  AND ("ends_on" IS NULL OR "starts_on" IS NULL OR "ends_on" >= "starts_on")
  AND ("signing_url" IS NULL OR ("signing_url" ~ '^https://[^[:space:]]{4,}$' AND char_length("signing_url") <= 2000 AND "signing_url" !~ '^https://[^/]*@'))
  AND ("signed_evidence_url" IS NULL OR ("signed_evidence_url" ~ '^https://[^[:space:]]{4,}$' AND char_length("signed_evidence_url") <= 2000 AND "signed_evidence_url" !~ '^https://[^/]*@'))
  AND ("status" <> 'ASSINADO' OR ("signed_on" IS NOT NULL AND "signed_by" IS NOT NULL AND char_length(btrim("signed_by")) BETWEEN 2 AND 120 AND "signed_evidence_url" IS NOT NULL))
  AND ("visibility" = 'INTERNO' OR "status" <> 'RASCUNHO'));

ALTER TABLE "contract_versions" ADD CONSTRAINT "contract_versions_values_check" CHECK (
  "number" >= 1 AND ("note" IS NULL OR char_length("note") <= 500)
  AND "document_url" ~ '^https://[^[:space:]]{4,}$' AND char_length("document_url") <= 2000 AND "document_url" !~ '^https://[^/]*@');

ALTER TABLE "reports" ADD CONSTRAINT "reports_values_check" CHECK (char_length(btrim("title")) BETWEEN 1 AND 160);

ALTER TABLE "report_versions" ADD CONSTRAINT "report_versions_values_check" CHECK (
  "number" >= 1 AND "period_end" >= "period_start"
  AND char_length(btrim("summary")) BETWEEN 1 AND 4000
  AND ("highlights" IS NULL OR char_length("highlights") <= 4000)
  AND ("limitations" IS NULL OR char_length("limitations") <= 4000)
  AND ("learnings" IS NULL OR char_length("learnings") <= 4000)
  AND ("next_steps" IS NULL OR char_length("next_steps") <= 4000)
  AND ("document_url" IS NULL OR ("document_url" ~ '^https://[^[:space:]]{4,}$' AND char_length("document_url") <= 2000 AND "document_url" !~ '^https://[^/]*@'))
  AND ("status" = 'RASCUNHO' OR ("published_at" IS NOT NULL AND "published_by_id" IS NOT NULL)));

-- ---------- 2) Quem pode ler dado financeiro ----------
-- STAFF so le com concessao explicita `finance:read` em client_members.permissions (decisao 2 de D-0029).
CREATE FUNCTION app_staff_finance_read(cid uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT app_audience() = 'staff' AND cid IS NOT NULL AND cid = app_client_id() AND app_user_id() IS NOT NULL AND EXISTS (
      SELECT 1 FROM client_members m
       WHERE m.client_id = cid AND m.user_id = app_user_id() AND m.role = 'STAFF' AND m.status = 'ACTIVE'
         AND 'finance:read' = ANY (m.permissions))
  $$;
REVOKE ALL ON FUNCTION app_staff_finance_read(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_staff_finance_read(uuid) TO nexo_app;

-- ADMIN, escopo de sistema ou STAFF com concessao, no cliente da sessao.
CREATE FUNCTION app_finance_reader(cid uuid) RETURNS boolean
  LANGUAGE sql STABLE
  AS $$ SELECT app_in_scope(cid) AND (app_is_admin() OR app_is_system() OR app_staff_finance_read(cid)) $$;

CREATE FUNCTION app_admin_or_system(cid uuid) RETURNS boolean
  LANGUAGE sql STABLE
  AS $$ SELECT app_in_scope(cid) AND (app_is_admin() OR app_is_system()) $$;

-- ---------- 3) Gatilhos ----------
-- Pagamento: imutavel; cobranca ABERTA; trava por cobranca (FOR UPDATE); soma liquida nunca passa do valor; estorno
-- total, uma vez, do mesmo valor e da mesma cobranca; numero de recibo sequencial por ano (trava por ano).
CREATE FUNCTION payments_guard() RETURNS trigger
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
CREATE TRIGGER payments_guard BEFORE INSERT OR UPDATE OR DELETE ON payments
  FOR EACH ROW EXECUTE FUNCTION payments_guard();
ALTER TABLE payments ENABLE ALWAYS TRIGGER payments_guard;

-- Cobranca: identidade imutavel; valor e competencia so em RASCUNHO; transicoes RASCUNHO->ABERTA, RASCUNHO->CANCELADA e
-- ABERTA->CANCELADA (esta so sem pagamento liquido); CANCELADA e terminal; nunca apaga.
CREATE FUNCTION invoices_guard() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  net integer;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'invoices: cobranca nao se apaga; cancele' USING ERRCODE = '42501';
  END IF;
  IF NEW.id <> OLD.id OR NEW.client_id <> OLD.client_id OR NEW.kind <> OLD.kind OR NEW.created_by_id <> OLD.created_by_id
     OR NEW.idempotency_key <> OLD.idempotency_key OR NEW.subscription_id IS DISTINCT FROM OLD.subscription_id THEN
    RAISE EXCEPTION 'invoices: identidade da cobranca nao muda' USING ERRCODE = '42501';
  END IF;
  IF OLD.status <> 'RASCUNHO' AND (NEW.amount_cents <> OLD.amount_cents OR NEW.competence_year <> OLD.competence_year OR NEW.competence_month <> OLD.competence_month) THEN
    RAISE EXCEPTION 'invoices: valor e competencia nao mudam depois de emitida; cancele e crie outra' USING ERRCODE = '23514';
  END IF;
  IF NEW.status <> OLD.status THEN
    IF OLD.status = 'RASCUNHO' AND NEW.status IN ('ABERTA', 'CANCELADA') THEN
      NULL;
    ELSIF OLD.status = 'ABERTA' AND NEW.status = 'CANCELADA' THEN
      SELECT COALESCE(SUM(CASE WHEN kind = 'PAGAMENTO' THEN amount_cents ELSE -amount_cents END), 0) INTO net
        FROM payments WHERE invoice_id = OLD.id;
      IF net <> 0 THEN
        RAISE EXCEPTION 'invoices: cobranca com pagamento nao se cancela; estorne antes' USING ERRCODE = '23514';
      END IF;
    ELSE
      RAISE EXCEPTION 'invoices: transicao de situacao nao permitida (%, %)', OLD.status, NEW.status USING ERRCODE = '23514';
    END IF;
  END IF;
  IF OLD.status = 'CANCELADA' AND (to_jsonb(NEW) - 'updated_at') <> (to_jsonb(OLD) - 'updated_at') THEN
    RAISE EXCEPTION 'invoices: cobranca cancelada nao muda' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER invoices_guard BEFORE UPDATE OR DELETE ON invoices
  FOR EACH ROW EXECUTE FUNCTION invoices_guard();
ALTER TABLE invoices ENABLE ALWAYS TRIGGER invoices_guard;

-- Versao de contrato: so nasce (sem UPDATE nem DELETE). Contrato: versao atual precisa ser do proprio contrato.
CREATE FUNCTION contract_versions_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'contract_versions: versao de contrato nao se altera nem se apaga; crie outra' USING ERRCODE = '42501';
END
$$;
CREATE TRIGGER contract_versions_guard BEFORE UPDATE OR DELETE ON contract_versions
  FOR EACH ROW EXECUTE FUNCTION contract_versions_guard();
ALTER TABLE contract_versions ENABLE ALWAYS TRIGGER contract_versions_guard;

CREATE FUNCTION contracts_guard() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'contracts: contrato nao se apaga; encerre' USING ERRCODE = '42501';
  END IF;
  IF NEW.id <> OLD.id OR NEW.client_id <> OLD.client_id OR NEW.created_by_id <> OLD.created_by_id THEN
    RAISE EXCEPTION 'contracts: identidade do contrato nao muda' USING ERRCODE = '42501';
  END IF;
  IF NEW.current_version_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM contract_versions v WHERE v.id = NEW.current_version_id AND v.contract_id = NEW.id AND v.client_id = NEW.client_id) THEN
    RAISE EXCEPTION 'contracts: a versao atual precisa ser deste contrato' USING ERRCODE = '23514';
  END IF;
  IF OLD.status = 'ENCERRADO' AND NEW.status <> 'ENCERRADO' THEN
    RAISE EXCEPTION 'contracts: contrato encerrado nao reabre' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER contracts_guard BEFORE UPDATE OR DELETE ON contracts
  FOR EACH ROW EXECUTE FUNCTION contracts_guard();
ALTER TABLE contracts ENABLE ALWAYS TRIGGER contracts_guard;

-- Relatorio: nasce RASCUNHO; so ADMIN (ou sistema) publica; PUBLICADO e retrato imutavel (so vira SUBSTITUIDA); nunca apaga.
CREATE FUNCTION report_versions_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'report_versions: versao de relatorio nao se apaga' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'RASCUNHO' OR NEW.published_at IS NOT NULL OR NEW.published_by_id IS NOT NULL THEN
      RAISE EXCEPTION 'report_versions: a versao nasce como rascunho' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.id <> OLD.id OR NEW.client_id <> OLD.client_id OR NEW.report_id <> OLD.report_id OR NEW.number <> OLD.number OR NEW.created_by_id <> OLD.created_by_id THEN
    RAISE EXCEPTION 'report_versions: identidade da versao nao muda' USING ERRCODE = '42501';
  END IF;
  IF OLD.status = 'RASCUNHO' THEN
    IF NEW.status = 'PUBLICADA' AND NOT (app_is_admin() OR app_is_system()) THEN
      RAISE EXCEPTION 'report_versions: so o administrador publica' USING ERRCODE = '42501';
    END IF;
    IF NEW.status = 'SUBSTITUIDA' THEN
      RAISE EXCEPTION 'report_versions: rascunho nao vira substituida' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status = 'PUBLICADA' AND NEW.status = 'SUBSTITUIDA'
     AND (to_jsonb(NEW) - 'status') = (to_jsonb(OLD) - 'status') AND (app_is_admin() OR app_is_system()) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'report_versions: relatorio publicado e retrato imutavel; crie uma nova versao' USING ERRCODE = '42501';
END
$$;
CREATE TRIGGER report_versions_guard BEFORE INSERT OR UPDATE OR DELETE ON report_versions
  FOR EACH ROW EXECUTE FUNCTION report_versions_guard();
ALTER TABLE report_versions ENABLE ALWAYS TRIGGER report_versions_guard;

-- ---------- 4) Dados da agencia para PIX e recibo ----------
INSERT INTO agency_settings (id) VALUES ('agency');

-- O servidor (depois de conferir `finance:read`) le por esta funcao; so existe com cliente na sessao ou escopo de sistema.
CREATE FUNCTION agency_payment_info()
  RETURNS TABLE (legal_name text, document text, city text, pix_key_type text, pix_key text, pix_beneficiary text, pix_city text)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF app_client_id() IS NULL AND NOT app_is_system() THEN
    RAISE EXCEPTION 'agency_payment_info: so com cliente na sessao' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT s.legal_name, s.document, s.city, s.pix_key_type, s.pix_key, s.pix_beneficiary, s.pix_city
    FROM agency_settings s WHERE s.id = 'agency';
END
$$;
REVOKE ALL ON FUNCTION agency_payment_info() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION agency_payment_info() TO nexo_app;

-- ---------- 5) Sino: tipos novos e publico "so os donos" ----------
ALTER TABLE notifications DROP CONSTRAINT notifications_values_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_values_check CHECK (
  "type" IN ('CONTENT_SENT_FOR_APPROVAL', 'CONTENT_APPROVED', 'CONTENT_CHANGES_REQUESTED', 'COMMENT_ADDED',
             'SCRIPT_SENT', 'SCRIPT_AWAITING_APPROVAL', 'RECORDING_SUBMITTED', 'RECORDING_RERECORD_REQUESTED', 'INVITATION_ACCEPTED',
             'INVOICE_ISSUED', 'PAYMENT_RECORDED', 'REPORT_PUBLISHED', 'CONTRACT_SHARED')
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
  ELSIF p_audience = 'CLIENT_OWNERS' THEN
    -- Financeiro e contratos: so o dono (o colaborador nunca ve esse dado, entao nunca e avisado dele).
    RETURN QUERY
      SELECT m.user_id FROM client_members m JOIN users u ON u.id = m.user_id
       WHERE m.client_id = p_client_id AND m.status = 'ACTIVE' AND m.role = 'CLIENT_OWNER'
         AND NOT (u.banned AND (u.ban_expires IS NULL OR u.ban_expires > now()));
  ELSE
    RAISE EXCEPTION 'notification_recipients: publico desconhecido' USING ERRCODE = '22023';
  END IF;
END
$$;

-- ---------- 6) GRANT minimo e RLS forcada ----------
GRANT SELECT, UPDATE ("legal_name", "document", "city", "pix_key_type", "pix_key", "pix_beneficiary", "pix_city", "updated_by_id", "updated_at") ON agency_settings TO nexo_app;
GRANT SELECT, INSERT ON invoices TO nexo_app;
GRANT UPDATE ("status", "description", "amount_cents", "due_on", "competence_year", "competence_month", "boleto_url", "pix_enabled", "shared_note",
              "issued_at", "cancelled_at", "cancel_reason", "updated_at") ON invoices TO nexo_app;
GRANT SELECT, INSERT ON invoice_internal TO nexo_app;
GRANT UPDATE ("note", "updated_by_id", "updated_at") ON invoice_internal TO nexo_app;
GRANT SELECT, INSERT ON payments TO nexo_app;
GRANT SELECT, INSERT ON contracts TO nexo_app;
GRANT UPDATE ("title", "status", "visibility", "starts_on", "ends_on", "signing_url", "signed_on", "signed_by", "signed_evidence_url", "current_version_id", "updated_at") ON contracts TO nexo_app;
GRANT SELECT, INSERT ON contract_versions TO nexo_app;
GRANT SELECT, INSERT ON reports TO nexo_app;
GRANT SELECT, INSERT ON report_versions TO nexo_app;
GRANT UPDATE ("status", "period_start", "period_end", "summary", "highlights", "limitations", "learnings", "next_steps", "document_url", "delivery_snapshot", "published_at", "published_by_id") ON report_versions TO nexo_app;

ALTER TABLE agency_settings   ENABLE ROW LEVEL SECURITY; ALTER TABLE agency_settings   FORCE ROW LEVEL SECURITY;
ALTER TABLE invoices          ENABLE ROW LEVEL SECURITY; ALTER TABLE invoices          FORCE ROW LEVEL SECURITY;
ALTER TABLE invoice_internal  ENABLE ROW LEVEL SECURITY; ALTER TABLE invoice_internal  FORCE ROW LEVEL SECURITY;
ALTER TABLE payments          ENABLE ROW LEVEL SECURITY; ALTER TABLE payments          FORCE ROW LEVEL SECURITY;
ALTER TABLE contracts         ENABLE ROW LEVEL SECURITY; ALTER TABLE contracts         FORCE ROW LEVEL SECURITY;
ALTER TABLE contract_versions ENABLE ROW LEVEL SECURITY; ALTER TABLE contract_versions FORCE ROW LEVEL SECURITY;
ALTER TABLE reports           ENABLE ROW LEVEL SECURITY; ALTER TABLE reports           FORCE ROW LEVEL SECURITY;
ALTER TABLE report_versions   ENABLE ROW LEVEL SECURITY; ALTER TABLE report_versions   FORCE ROW LEVEL SECURITY;

-- Dados da agencia: so o ADMIN (ou sistema) le e escreve a linha crua; o resto usa agency_payment_info().
CREATE POLICY agency_settings_select ON agency_settings FOR SELECT TO nexo_app USING (app_is_admin() OR app_is_system());
CREATE POLICY agency_settings_update ON agency_settings FOR UPDATE TO nexo_app USING (app_is_admin() OR app_is_system()) WITH CHECK (app_is_admin() OR app_is_system());

-- Cobranca: ADMIN/sistema e STAFF com concessao leem tudo; o DONO ativo le so o que foi emitido (nunca rascunho);
-- colaborador nunca. Escrever: so ADMIN/sistema.
CREATE POLICY invoices_select ON invoices FOR SELECT TO nexo_app
  USING (app_finance_reader(client_id) OR (status <> 'RASCUNHO' AND app_is_active_owner(client_id)));
CREATE POLICY invoices_insert ON invoices FOR INSERT TO nexo_app WITH CHECK (app_admin_or_system(client_id));
CREATE POLICY invoices_update ON invoices FOR UPDATE TO nexo_app USING (app_admin_or_system(client_id)) WITH CHECK (app_admin_or_system(client_id));

-- Observacao interna: so a agencia (ADMIN e STAFF com concessao leem; so ADMIN escreve). O cliente nunca.
CREATE POLICY invoice_internal_select ON invoice_internal FOR SELECT TO nexo_app USING (app_finance_reader(client_id));
CREATE POLICY invoice_internal_insert ON invoice_internal FOR INSERT TO nexo_app WITH CHECK (app_admin_or_system(client_id));
CREATE POLICY invoice_internal_update ON invoice_internal FOR UPDATE TO nexo_app USING (app_admin_or_system(client_id)) WITH CHECK (app_admin_or_system(client_id));

-- Pagamento: ve quem ve a cobranca (o dono, so de cobranca emitida). Escrever: so ADMIN/sistema (gatilho faz o resto).
CREATE POLICY payments_select ON payments FOR SELECT TO nexo_app
  USING (app_finance_reader(client_id) OR (app_is_active_owner(client_id) AND EXISTS (
    SELECT 1 FROM invoices i WHERE i.client_id = payments.client_id AND i.id = payments.invoice_id)));
CREATE POLICY payments_insert ON payments FOR INSERT TO nexo_app WITH CHECK (app_admin_or_system(client_id) AND actor_id = COALESCE(app_user_id(), actor_id));

-- Contrato: o dono ve so o COMPARTILHADO; colaborador nunca; STAFF so com concessao.
CREATE POLICY contracts_select ON contracts FOR SELECT TO nexo_app
  USING (app_finance_reader(client_id) OR (visibility = 'COMPARTILHADO' AND app_is_active_owner(client_id)));
CREATE POLICY contracts_insert ON contracts FOR INSERT TO nexo_app WITH CHECK (app_admin_or_system(client_id));
CREATE POLICY contracts_update ON contracts FOR UPDATE TO nexo_app USING (app_admin_or_system(client_id)) WITH CHECK (app_admin_or_system(client_id));
CREATE POLICY contract_versions_select ON contract_versions FOR SELECT TO nexo_app
  USING (EXISTS (SELECT 1 FROM contracts c WHERE c.client_id = contract_versions.client_id AND c.id = contract_versions.contract_id));
CREATE POLICY contract_versions_insert ON contract_versions FOR INSERT TO nexo_app WITH CHECK (app_admin_or_system(client_id));

-- Relatorio: a agencia (ADMIN e STAFF atribuido) le tudo e escreve rascunho; o cliente (dono e colaborador) so ve o PUBLICADO.
CREATE POLICY reports_select ON reports FOR SELECT TO nexo_app
  USING (app_in_scope(client_id) AND (app_is_agency() OR app_is_system() OR EXISTS (
    SELECT 1 FROM report_versions v WHERE v.client_id = reports.client_id AND v.report_id = reports.id AND v.status = 'PUBLICADA')));
CREATE POLICY reports_insert ON reports FOR INSERT TO nexo_app WITH CHECK (app_in_scope(client_id) AND (app_is_agency() OR app_is_system()));
CREATE POLICY report_versions_select ON report_versions FOR SELECT TO nexo_app
  USING (app_in_scope(client_id) AND (app_is_agency() OR app_is_system() OR status = 'PUBLICADA'));
CREATE POLICY report_versions_insert ON report_versions FOR INSERT TO nexo_app WITH CHECK (app_in_scope(client_id) AND (app_is_agency() OR app_is_system()));
CREATE POLICY report_versions_update ON report_versions FOR UPDATE TO nexo_app
  USING (app_in_scope(client_id) AND (app_is_agency() OR app_is_system()))
  WITH CHECK (app_in_scope(client_id) AND (app_is_agency() OR app_is_system()));
