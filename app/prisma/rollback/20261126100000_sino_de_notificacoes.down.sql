-- Desfaz 20261126100000_sino_de_notificacoes. Rodar com o dono do banco, so em dev/teste.
-- Em producao, a volta e restaurar o backup tirado antes da migration (playbook/vps.md). Apaga TODOS os avisos.
-- Apos rodar, apague a linha desta migration em _prisma_migrations para poder reaplicar.
DROP TRIGGER IF EXISTS notifications_guard ON notifications;
DROP FUNCTION IF EXISTS notifications_guard();
DROP FUNCTION IF EXISTS notification_recipients(uuid, text);
DROP TABLE IF EXISTS notifications;
