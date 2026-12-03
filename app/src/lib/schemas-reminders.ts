import { z } from "zod";
import { isoDateSchema } from "@/lib/iso-date";

// Corpos da API de lembretes e de push (spec 0006). strictObject: campo desconhecido e recusado.
export const reminderBody = z.strictObject({
  title: z.string().trim().min(1, "Informe o título.").max(120),
  message: z.string().trim().max(200).nullish(),
  date: isoDateSchema,
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a hora no formato HH:MM."),
  target: z.enum(["INICIO", "APROVACOES", "ROTEIROS", "CALENDARIO", "REUNIOES", "FINANCEIRO"]),
  audience: z.enum(["CLIENT_ALL", "CLIENT_OWNERS"]),
  repeat: z.enum(["NENHUMA", "SEMANAL", "MENSAL"]),
});

export const pushSubscribeBody = z.strictObject({
  endpoint: z.string().min(20).max(1000),
  keys: z.strictObject({
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{80,100}$/, "Chave do aparelho inválida."),
    auth: z.string().regex(/^[A-Za-z0-9_-]{16,32}$/, "Chave do aparelho inválida."),
  }),
});

export const pushUnsubscribeBody = z.strictObject({ endpoint: z.string().min(20).max(1000) });
