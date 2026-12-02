-- Fase 4.5, lote D (suporte ao cliente): senha temporaria com troca obrigatoria.
-- O acesso de suporte ("entrar como") usa sessions.impersonated_by, que ja existe.
-- Reversao: prisma/rollback/20261205100000_fase45_suporte.down.sql

ALTER TABLE "users"
  ADD COLUMN "must_change_password" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "temp_password_expires_at" TIMESTAMPTZ(3);

-- Qualquer troca de senha (pela pessoa, por link de redefinicao ou por outro caminho) encerra a exigencia.
-- Quem cria a senha temporaria grava a senha primeiro e marca a exigencia depois, na mesma transacao.
CREATE FUNCTION accounts_password_changed() RETURNS trigger
  LANGUAGE plpgsql SET search_path = public, pg_temp
  AS $$
BEGIN
  UPDATE users SET must_change_password = false, temp_password_expires_at = NULL
   WHERE id = NEW.user_id AND (must_change_password OR temp_password_expires_at IS NOT NULL);
  RETURN NULL;
END
$$;

CREATE TRIGGER accounts_password_changed AFTER UPDATE OF password ON accounts
  FOR EACH ROW WHEN (NEW.password IS DISTINCT FROM OLD.password) EXECUTE FUNCTION accounts_password_changed();
ALTER TABLE accounts ENABLE ALWAYS TRIGGER accounts_password_changed;
