-- Desfaz 20261202100000_fase4_reunioes. Rodar com o dono do banco, so em dev/teste.
-- Em producao, a volta e restaurar o backup tirado antes da migration. Apaga TODAS as reunioes, decisoes e tarefas.
-- Apos rodar, apague a linha desta migration em _prisma_migrations para poder reaplicar.
DROP TRIGGER IF EXISTS meeting_tasks_guard ON meeting_tasks;
DROP FUNCTION IF EXISTS meeting_tasks_guard();
DROP TRIGGER IF EXISTS meeting_decisions_guard ON meeting_decisions;
DROP FUNCTION IF EXISTS meeting_decisions_guard();
DROP TRIGGER IF EXISTS meetings_guard ON meetings;
DROP FUNCTION IF EXISTS meetings_guard();
DROP TABLE IF EXISTS meeting_tasks;
DROP TABLE IF EXISTS meeting_decisions;
DROP TABLE IF EXISTS meetings;
DELETE FROM notifications WHERE type = 'MEETING_SHARED';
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
