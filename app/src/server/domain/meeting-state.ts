import { isRealIsoDate } from "@/lib/iso-date";

// Regras puras das reunioes (spec 0005, P4). O banco repete a maquina de status (gatilho meetings_guard); aqui ficam as regras
// que a tela e o servico usam e a conversao entre hora local (data + hora + fuso) e instante.

export type MeetingStatus = "AGENDADA" | "REALIZADA" | "CANCELADA";
export type MeetingVisibility = "INTERNO" | "COMPARTILHADO";
export type TaskSide = "AGENCIA" | "CLIENTE";
export type TaskStatus = "ABERTA" | "CONCLUIDA";

export const MEETING_STATUS_LABEL: Record<MeetingStatus, string> = { AGENDADA: "Agendada", REALIZADA: "Realizada", CANCELADA: "Cancelada" };
export const SIDE_LABEL: Record<TaskSide, string> = { AGENCIA: "Agência", CLIENTE: "Cliente" };

const NEXT: Record<MeetingStatus, readonly MeetingStatus[]> = { AGENDADA: ["REALIZADA", "CANCELADA"], REALIZADA: [], CANCELADA: ["AGENDADA"] };
export const nextMeetingStatuses = (from: MeetingStatus): readonly MeetingStatus[] => NEXT[from];
export const canMoveMeeting = (from: MeetingStatus, to: MeetingStatus): boolean => NEXT[from].includes(to);

/** O cliente ve a reuniao so quando esta compartilhada e nao cancelada (a RLS do banco repete a regra). */
export const meetingVisibleToClient = (m: { status: MeetingStatus; visibility: MeetingVisibility }): boolean => m.visibility === "COMPARTILHADO" && m.status !== "CANCELADA";

/** Realizada e compartilhada: o texto fica congelado (o que o cliente viu nao muda por baixo). */
export const isMeetingFrozen = (m: { status: MeetingStatus; visibility: MeetingVisibility }): boolean => m.status === "REALIZADA" && m.visibility === "COMPARTILHADO";

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz.length >= 3 && tz.length <= 64;
  } catch {
    return false;
  }
}

/** Diferenca (ms) entre a hora de parede no fuso e UTC naquele instante. */
function offsetMs(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(at);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second")) - Math.floor(at.getTime() / 1000) * 1000;
}

/** "2026-12-10" + "14:30" no fuso -> instante UTC. Devolve null se data, hora ou fuso forem invalidos. */
export function zonedToInstant(date: string, time: string, timeZone: string): Date | null {
  if (!isRealIsoDate(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || !isValidTimeZone(timeZone)) return null;
  const wall = Date.parse(`${date}T${time}:00Z`);
  if (Number.isNaN(wall)) return null;
  let t = wall - offsetMs(new Date(wall), timeZone);
  t = wall - offsetMs(new Date(t), timeZone); // segunda passada: o deslocamento pode mudar perto de uma troca de horario
  return new Date(t);
}

/** Instante -> data e hora de parede no fuso (para preencher o formulario de edicao). */
export function instantToZoned(at: Date, timeZone: string): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(at);
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { date: `${g("year")}-${g("month")}-${g("day")}`, time: `${g("hour")}:${g("minute")}` };
}

/** Texto para exibir: "10/12/2026 14:30 (America/Maceio)". Sempre no fuso da reuniao, nunca no do aparelho. */
export function formatMeetingWhen(at: Date, timeZone: string): string {
  const z = instantToZoned(at, timeZone);
  const [y, m, d] = z.date.split("-");
  return `${d}/${m}/${y} às ${z.time} (${timeZone})`;
}
