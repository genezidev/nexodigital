-- Fase 4.5, lote A: roteiro simples. O roteiro passa a poder ser so um titulo e o link do documento (Google Drive ou outro), criado em
-- outro lugar. Coluna nova, opcional, so https; roteiros antigos seguem iguais (a coluna fica vazia).
-- Reversao: prisma/rollback/20261203100000_fase45_roteiro_link.down.sql
ALTER TABLE "scripts" ADD COLUMN "document_url" TEXT;
ALTER TABLE "scripts" ADD CONSTRAINT "scripts_document_url_check" CHECK ("document_url" IS NULL OR ("document_url" ~ '^https://[^[:space:]]+$' AND char_length("document_url") <= 2048));
