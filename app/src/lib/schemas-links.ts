import { z } from "zod";

// Corpos da API da central de links (spec 0005, P2). strictObject: campo desconhecido e recusado. Datas so se existirem no calendario.
const iso = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a data no formato AAAA-MM-DD.")
  .refine((v) => new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v, "Essa data não existe no calendário.");

export const pageBody = z.strictObject({
  title: z.string().trim().min(1, "Informe o nome da página.").max(120),
  url: z.string().trim().min(1, "Informe o endereço da página.").max(500),
});

export const buttonBody = z.strictObject({
  pageId: z.uuid(),
  label: z.string().trim().min(1, "Informe o nome do botão.").max(80),
  destinationUrl: z.string().trim().min(1, "Informe o destino.").max(500),
  origin: z.string().trim().max(80).nullish(),
  utmSource: z.string().trim().max(60).nullish(),
  utmMedium: z.string().trim().max(60).nullish(),
  utmCampaign: z.string().trim().max(60).nullish(),
});

export const activeBody = z.strictObject({ kind: z.enum(["page", "button"]), id: z.uuid(), active: z.boolean() });

export const linkMetricBody = z.strictObject({
  pageId: z.uuid(),
  buttonId: z.uuid().nullish(),
  metricKey: z.enum(["VISITAS", "CLIQUES"]),
  periodStart: iso,
  periodEnd: iso,
  value: z.number().int("Use um número inteiro.").min(0, "O valor não pode ser negativo.").max(2_000_000_000),
  source: z.string().trim().min(1, "Informe a fonte.").max(80),
  evidenceUrl: z.string().trim().max(500).nullish(),
  note: z.string().trim().max(500).nullish(),
});

export const linkPublishBody = z.strictObject({ from: iso, to: iso });
