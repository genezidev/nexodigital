import { z } from "zod";
import { isoDateSchema } from "@/lib/iso-date";

// Corpos da API de reunioes (spec 0005, P4). strictObject: campo desconhecido e recusado. Data so se existir; hora HH:MM.
const text = (label: string, max: number) => z.string().trim().min(1, `Informe ${label}.`).max(max);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a hora no formato HH:MM.");
const participants = z.array(z.string().trim().min(1).max(120)).max(20, "No máximo 20 participantes.");

const meetingFields = {
  title: text("o título", 160),
  date: isoDateSchema,
  time,
  timezone: z.string().trim().min(3).max(64),
  durationMinutes: z.number().int().min(5).max(720).nullish(),
  link: z.string().trim().max(500).nullish(),
  agenda: z.string().trim().max(3000).nullish(),
  participants: participants.default([]),
  materialLinks: z.array(z.string().trim().min(1).max(500)).max(10, "No máximo 10 links de materiais.").default([]),
};

export const meetingBody = z.strictObject(meetingFields);
export const meetingEditBody = z.strictObject({ ...meetingFields, minutes: z.string().trim().max(6000).nullish() });
export const meetingStatusBody = z.strictObject({ to: z.enum(["AGENDADA", "REALIZADA", "CANCELADA"]), minutes: z.string().trim().max(6000).nullish() });
export const meetingVisibilityBody = z.strictObject({ visibility: z.enum(["INTERNO", "COMPARTILHADO"]) });
export const meetingDecisionBody = z.strictObject({ text: text("a decisão", 600) });
export const meetingTaskBody = z.strictObject({ title: text("a tarefa", 200), ownerSide: z.enum(["AGENCIA", "CLIENTE"]), ownerName: z.string().trim().max(120).nullish(), dueOn: isoDateSchema.nullish() });
export const meetingTaskUpdateBody = z.strictObject({ status: z.enum(["ABERTA", "CONCLUIDA"]).optional(), dueOn: isoDateSchema.nullish() });
