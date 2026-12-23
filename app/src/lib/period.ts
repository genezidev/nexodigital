// Filtro por periodo vindo da URL (spec 0011, lote 4): semana, mes ou datas. Valor invalido e ignorado (nunca 500).
import { isRealIsoDate } from "@/lib/iso-date";

export interface Period {
  mode: "tudo" | "semana" | "mes" | "datas";
  from?: string;
  to?: string;
  /** Valor do parametro que escolheu o periodo (para manter nos links). */
  params: { semana?: string; mes?: string; de?: string; ate?: string };
}

const shift = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** Segunda-feira da semana do dia. */
export function weekStart(iso: string): string {
  return shift(iso, -((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7));
}

const monthEnd = (ym: string) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).toISOString().slice(0, 10);

export function addMonths(ym: string, months: number): string {
  return new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + months, 1)).toISOString().slice(0, 7);
}

const date = (v: string | undefined) => (v && isRealIsoDate(v) ? v : undefined);

export function parsePeriod(get: (name: string) => string | undefined): Period {
  let de = date(get("de"));
  let ate = date(get("ate"));
  if (de || ate) {
    if (de && ate && de > ate) [de, ate] = [ate, de];
    return { mode: "datas", from: de, to: ate, params: { de, ate } };
  }
  const mes = get("mes");
  if (mes && /^20\d{2}-(0[1-9]|1[0-2])$/.test(mes)) return { mode: "mes", from: `${mes}-01`, to: monthEnd(mes), params: { mes } };
  const semana = date(get("semana"));
  if (semana) {
    const from = weekStart(semana);
    return { mode: "semana", from, to: shift(from, 6), params: { semana: from } };
  }
  return { mode: "tudo", params: {} };
}

/** O intervalo do item (inicio e fim, qualquer um pode faltar) encosta no periodo? Item sem data nenhuma so aparece em "tudo". */
export function inPeriod(period: Period, start: string | null | undefined, end: string | null | undefined = start): boolean {
  if (period.mode === "tudo") return true;
  if (!start && !end) return false;
  if (period.from && end && end < period.from) return false;
  if (period.to && start && start > period.to) return false;
  return true;
}

export const previousWeek = (todayIso: string) => shift(weekStart(todayIso), -7);
