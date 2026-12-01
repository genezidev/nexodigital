import { z } from "zod";
import { isoDateSchema } from "@/lib/iso-date";

// Corpos da API de melhorias (spec 0005, P3). strictObject: campo desconhecido e recusado. Datas so se existirem no calendario.
const iso = isoDateSchema;

const text = (label: string, max: number) => z.string().trim().min(1, `Informe ${label}.`).max(max);

export const improvementBody = z.strictObject({
  category: z.enum(["CONTRATADO", "BONUS", "ADICIONAL"]),
  title: text("o título", 160),
  description: text("a descrição", 2000),
  expectedBenefit: z.string().trim().max(1000).nullish(),
  occurredOn: iso,
});

export const improvementEditBody = z.strictObject({
  title: text("o título", 160),
  description: text("a descrição", 2000),
  expectedBenefit: z.string().trim().max(1000).nullish(),
  observedBenefit: z.string().trim().max(1000).nullish(),
  occurredOn: iso,
});

export const improvementStatusBody = z.strictObject({
  to: z.enum(["PLANEJADA", "EM_ANDAMENTO", "CONCLUIDA", "CANCELADA"]),
  observedBenefit: z.string().trim().max(1000).nullish(),
});

export const improvementEvidenceBody = z.strictObject({
  url: z.string().trim().min(1, "Informe o link.").max(500),
  label: z.string().trim().max(120).nullish(),
});

export const improvementVisibilityBody = z.strictObject({ visibility: z.enum(["INTERNO", "COMPARTILHADO"]) });
