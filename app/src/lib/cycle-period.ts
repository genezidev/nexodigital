// Periodo do ciclo pela mensalidade (spec 0012). Funcoes puras, usadas no servidor e nas telas.

export interface CyclePeriod {
  year: number;
  month: number;
  startsOn: Date | string;
  endsOn: Date | string;
}

const isoDay = (d: Date | string) => (typeof d === "string" ? d : d.toISOString()).slice(0, 10);
const ddmm = (d: Date | string) => `${isoDay(d).slice(8, 10)}/${isoDay(d).slice(5, 7)}`;
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
/** Dia `day` do mes (1 a 12; 13 vira janeiro do ano seguinte); mes mais curto usa o ultimo dia. */
function anchor(year: number, month: number, day: number): Date {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const y = first.getUTCFullYear();
  const m = first.getUTCMonth() + 1;
  return new Date(Date.UTC(y, m - 1, Math.min(day, lastDay(y, m))));
}

/** Ciclo (ano, mes) de uma mensalidade que comeca no dia `startDay`: do dia D ate a vespera do dia D seguinte. */
export function periodFor(year: number, month: number, startDay: number): { startsOn: Date; endsOn: Date } {
  return { startsOn: anchor(year, month, startDay), endsOn: new Date(anchor(year, month + 1, startDay).getTime() - 86_400_000) };
}

export function periodContains(c: Pick<CyclePeriod, "startsOn" | "endsOn">, date: Date | string): boolean {
  const d = isoDay(date);
  return d >= isoDay(c.startsOn) && d <= isoDay(c.endsOn);
}

/** "10/12 a 09/01". */
export const periodText = (c: Pick<CyclePeriod, "startsOn" | "endsOn">) => `${ddmm(c.startsOn)} a ${ddmm(c.endsOn)}`;

/** "12/2026 (10/12 a 09/01)". */
export const cycleLabel = (c: CyclePeriod) => `${String(c.month).padStart(2, "0")}/${c.year} (${periodText(c)})`;

/** O ciclo que contem hoje; sem ele, o mais recente que ja comecou; sem nenhum, o primeiro futuro. */
export function pickCurrentCycle<T extends Pick<CyclePeriod, "startsOn" | "endsOn">>(cycles: T[], today: string): T | null {
  const sorted = [...cycles].sort((a, b) => isoDay(b.startsOn).localeCompare(isoDay(a.startsOn)));
  return sorted.find((c) => periodContains(c, today)) ?? sorted.find((c) => isoDay(c.startsOn) <= today) ?? sorted.at(-1) ?? null;
}
