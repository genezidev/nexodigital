import { z } from "zod";

// Corpos da API de indicadores (spec 0005, P1). strictObject: campo desconhecido e recusado.
// Data de calendario real: "2026-02-31" tem o formato certo mas nao existe (o JS a empurraria para marco), entao e recusada.
const iso = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a data no formato AAAA-MM-DD.")
  .refine((v) => new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v, "Essa data não existe no calendário.");
const origin = z.enum(["ORGANICO", "PAGO", "TOTAL", "NAO_INFORMADO"]);
const metricKey = z.string().min(1).max(40);

export const accountBody = z.strictObject({
  network: z.enum(["INSTAGRAM", "FACEBOOK", "TIKTOK", "YOUTUBE", "LINKEDIN", "SITE", "OUTRA"]),
  handle: z.string().trim().min(1, "Informe o nome do canal.").max(80),
});
export const accountPatchBody = z.strictObject({ active: z.boolean() });

export const metricBody = z.strictObject({
  accountId: z.uuid(),
  metricKey,
  origin,
  periodStart: iso,
  periodEnd: iso,
  value: z.number().finite().min(0, "O valor não pode ser negativo.").max(999_999_999_999),
  source: z.string().trim().min(1, "Informe a fonte.").max(80),
  evidenceUrl: z.string().trim().max(500).nullish(),
  note: z.string().trim().max(500).nullish(),
});

const mapping = z.strictObject({
  metric: z.string().max(200).nullable(),
  fixedMetric: z.string().max(40).nullable(),
  periodStart: z.string().min(1).max(200),
  periodEnd: z.string().max(200).nullable(),
  value: z.string().min(1).max(200),
});

export const importBody = z.strictObject({
  accountId: z.uuid(),
  source: z.string().trim().min(1, "Informe a fonte.").max(80),
  fileName: z.string().max(200),
  // O arquivo vai como texto no corpo (teto de 1 MB do app; o servico recusa mais que isso).
  csv: z.string().min(1).max(1_048_576),
  mapping,
  origin,
});

export const publishBody = z.strictObject({ from: iso, to: iso });
