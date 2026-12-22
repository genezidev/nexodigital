import { z } from "zod";
import { IDEA_FORMATS } from "@/lib/ideas";

// Corpos da API do banco de ideias (spec 0012). strictObject: campo desconhecido e recusado.

export const ideaBody = z.strictObject({
  url: z.string().trim().min(1, "Cole o link do Instagram.").max(500),
  title: z.string().trim().min(1, "Informe o título.").max(160),
  format: z.enum(IDEA_FORMATS),
  cycleId: z.uuid().nullish(),
  note: z.string().trim().max(1000).nullish(),
});

export const ideaUseBody = z.strictObject({ used: z.boolean(), contentId: z.uuid().nullish() });
