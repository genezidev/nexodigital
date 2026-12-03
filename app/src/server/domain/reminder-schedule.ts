import { instantToZoned, zonedToInstant } from "@/server/domain/meeting-state";

// Regras puras dos lembretes (spec 0006): destino, repeticao e a proxima data. A hora e sempre a de parede no fuso do cliente.

export const REMINDER_TARGETS = ["INICIO", "APROVACOES", "ROTEIROS", "CALENDARIO", "REUNIOES", "FINANCEIRO"] as const;
export const REMINDER_AUDIENCES = ["CLIENT_ALL", "CLIENT_OWNERS"] as const;
export const REMINDER_REPEATS = ["NENHUMA", "SEMANAL", "MENSAL"] as const;
export type ReminderTarget = (typeof REMINDER_TARGETS)[number];
export type ReminderAudience = (typeof REMINDER_AUDIENCES)[number];
export type ReminderRepeat = (typeof REMINDER_REPEATS)[number];
export type ReminderStatus = "AGENDADO" | "CONCLUIDO" | "CANCELADO";

export const TARGET_LABEL: Record<ReminderTarget, string> = {
  INICIO: "Início do portal",
  APROVACOES: "Aprovações",
  ROTEIROS: "Roteiros",
  CALENDARIO: "Calendário",
  REUNIOES: "Reuniões",
  FINANCEIRO: "Financeiro",
};
export const TARGET_HREF: Record<ReminderTarget, string> = {
  INICIO: "/portal",
  APROVACOES: "/portal/approvals",
  ROTEIROS: "/portal/scripts",
  CALENDARIO: "/portal/calendar",
  REUNIOES: "/portal/meetings",
  FINANCEIRO: "/portal/finance",
};
export const AUDIENCE_LABEL: Record<ReminderAudience, string> = { CLIENT_ALL: "Todas as pessoas do cliente", CLIENT_OWNERS: "Só o responsável do cliente" };
export const REPEAT_LABEL: Record<ReminderRepeat, string> = { NENHUMA: "Uma vez", SEMANAL: "Toda semana", MENSAL: "Todo mês" };
export const REMINDER_STATUS_LABEL: Record<ReminderStatus, string> = { AGENDADO: "Agendado", CONCLUIDO: "Enviado", CANCELADO: "Cancelado" };

const addDays = (date: string, days: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Mesmo dia-ancora no mes seguinte; em mes curto, o ultimo dia (e depois volta ao dia-ancora). */
function nextMonth(date: string, anchorDay: number): string {
  const [y, m] = date.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(anchorDay, last))).toISOString().slice(0, 10);
}

export interface Schedule {
  timezone: string;
  localTime: string;
  repeat: ReminderRepeat;
  anchorDay: number;
}

/**
 * Proxima data depois de um disparo. Pula as que ja passaram (tarefa atrasada dispara UMA vez, sem enxurrada).
 * Devolve null quando o lembrete nao repete.
 */
export function nextRun(previous: Date, schedule: Schedule, now: Date): Date | null {
  if (schedule.repeat === "NENHUMA") return null;
  let date = instantToZoned(previous, schedule.timezone).date;
  for (let i = 0; i < 1000; i += 1) {
    date = schedule.repeat === "SEMANAL" ? addDays(date, 7) : nextMonth(date, schedule.anchorDay);
    const at = zonedToInstant(date, schedule.localTime, schedule.timezone);
    if (at && at > now && at > previous) return at;
  }
  return null;
}
