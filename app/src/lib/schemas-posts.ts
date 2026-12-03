import { z } from "zod";
import { isoDateSchema } from "@/lib/iso-date";

// Registro de publicacao feita fora do fluxo (spec 0007). strictObject: campo desconhecido e recusado.
export const publishedPostBody = z.strictObject({
  cycleId: z.string().uuid("Escolha o ciclo."),
  title: z.string().trim().min(1, "Informe o título.").max(200),
  publicationUrl: z.string().trim().min(1, "Informe o link da publicação.").max(2048),
  publishedOn: isoDateSchema,
  format: z.enum(["ARTE", "CARROSSEL", "REEL_ANIMADO", "REEL_HUMANIZADO", "STORY", "OUTRO"]),
  channel: z.enum(["INSTAGRAM", "FACEBOOK", "TIKTOK", "YOUTUBE", "LINKEDIN", "OUTRO"]),
});
