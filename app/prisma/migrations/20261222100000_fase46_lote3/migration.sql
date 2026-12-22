-- Fase 4.6, lote 3 (spec 0011): links de materiais na reuniao (ate 10, https). Aditiva: a versao anterior do app ignora a coluna.
-- Reuniao realizada e compartilhada continua congelada, agora tambem nos materiais.
-- Reversao: prisma/rollback/20261222100000_fase46_lote3.down.sql

ALTER TABLE "meetings" ADD COLUMN "material_links" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_material_links_check" CHECK (
  cardinality("material_links") <= 10
  AND array_position("material_links", NULL) IS NULL
  AND array_position("material_links", '') IS NULL
  AND char_length(array_to_string("material_links", E'\n')) <= 5009
  AND array_to_string("material_links", E'\n') ~ '^(https://[^[:space:]]+(\nhttps://[^[:space:]]+)*)?$');
GRANT UPDATE ("material_links") ON meetings TO nexo_app;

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
    OR NEW.participants <> OLD.participants OR NEW.material_links <> OLD.material_links OR NEW.held_at IS DISTINCT FROM OLD.held_at) THEN
    RAISE EXCEPTION 'meetings: reuniao realizada e compartilhada nao muda; deixe de compartilhar para corrigir' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
