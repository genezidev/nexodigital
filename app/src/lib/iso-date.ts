import { z } from "zod";

/**
 * Data civil AAAA-MM-DD que existe no calendario. "2026-02-31" tem o formato certo mas nao existe (o JS a empurraria para marco);
 * texto vazio ou fora do formato nunca chega ao `Date`: o `refine` roda mesmo quando o `regex` falha e `toISOString()` lanca erro em
 * data invalida (virava 500 em vez de 422).
 */
export function isRealIsoDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a data no formato AAAA-MM-DD.").refine(isRealIsoDate, "Essa data não existe no calendário.");
