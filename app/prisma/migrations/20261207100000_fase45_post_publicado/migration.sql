-- Fase 4.5, lote E parte 3 (spec 0007): registro de publicacao feita fora do fluxo do portal (posts anteriores ao sistema).
-- A peca nasce PUBLICADA, sem versao e sem aprovacao, e fica marcada para sempre: o cliente ve que nao passou por ele.
-- Reversao: prisma/rollback/20261207100000_fase45_post_publicado.down.sql

ALTER TABLE contents ADD COLUMN "registered_published" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE contents ADD CONSTRAINT contents_registered_check CHECK (
  NOT registered_published
  OR (status IN ('PUBLICADO', 'ANALISADO') AND published_at IS NOT NULL AND publication_url IS NOT NULL AND current_version_id IS NULL));

-- A marca so nasce na criacao: nenhuma peca do fluxo normal vira "registro", e nenhum registro perde a marca.
CREATE FUNCTION contents_registered_guard() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.registered_published IS DISTINCT FROM OLD.registered_published THEN
    RAISE EXCEPTION 'contents: a marca de registro de publicacao nao muda' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER contents_registered_guard BEFORE UPDATE ON contents FOR EACH ROW EXECUTE FUNCTION contents_registered_guard();
ALTER TABLE contents ENABLE ALWAYS TRIGGER contents_registered_guard;
