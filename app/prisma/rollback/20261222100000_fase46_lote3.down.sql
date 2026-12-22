-- Reverte 20261222100000_fase46_lote3. Os links de materiais gravados sao perdidos.
BEGIN;
CREATE OR REPLACE FUNCTION meetings_guard() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'AGENDADA' OR NEW.visibility <> 'INTERNO' OR NEW.minutes IS NOT NULL THEN
      RAISE EXCEPTION 'meetings: a reuniao nasce agendada, interna e sem ata' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.id <> OLD.id OR NEW.client_id <> OLD.client_id OR NEW.created_by_id <> OLD.created_by_id OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'meetings: cliente e autoria nao mudam' USING ERRCODE = '42501';
  END IF;
  IF NEW.status <> OLD.status AND NOT (
       (OLD.status = 'AGENDADA'  AND NEW.status IN ('REALIZADA', 'CANCELADA'))
    OR (OLD.status = 'CANCELADA' AND NEW.status = 'AGENDADA')) THEN
    RAISE EXCEPTION 'meetings: transicao de status nao permitida (% para %)', OLD.status, NEW.status USING ERRCODE = '42501';
  END IF;
  IF NEW.visibility = 'COMPARTILHADO' AND OLD.visibility <> 'COMPARTILHADO' AND NOT (app_audience() = 'admin' OR app_is_system()) THEN
    RAISE EXCEPTION 'meetings: so o administrador compartilha com o cliente' USING ERRCODE = '42501';
  END IF;
  IF OLD.status = 'REALIZADA' AND OLD.visibility = 'COMPARTILHADO' AND NEW.visibility = 'COMPARTILHADO' AND (
       NEW.title <> OLD.title OR NEW.starts_at <> OLD.starts_at OR NEW.timezone <> OLD.timezone
    OR NEW.duration_minutes IS DISTINCT FROM OLD.duration_minutes OR NEW.link IS DISTINCT FROM OLD.link
    OR NEW.agenda IS DISTINCT FROM OLD.agenda OR NEW.minutes IS DISTINCT FROM OLD.minutes
    OR NEW.participants <> OLD.participants OR NEW.held_at IS DISTINCT FROM OLD.held_at) THEN
    RAISE EXCEPTION 'meetings: reuniao realizada e compartilhada nao muda; deixe de compartilhar para corrigir' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
ALTER TABLE "meetings" DROP COLUMN "material_links";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261222100000_fase46_lote3';
COMMIT;
