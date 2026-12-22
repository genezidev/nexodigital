import { periodContains, pickCurrentCycle, type CyclePeriod } from "@/lib/cycle-period";

export const ALL_CYCLES = "todos";
export const cycleCookie = (area: "conteudos" | "melhorias" | "portal-melhorias", clientId: string) => `nexo_ciclo_${area}_${clientId}`;

/** Ciclo a mostrar: o da URL; senao o lembrado; senao o de hoje. `todos` mostra tudo. Valor desconhecido e ignorado. */
export function chooseCycle<T extends CyclePeriod & { id: string }>(cycles: T[], today: string, fromUrl: string | undefined, remembered: string | undefined, extra: string[] = []): string {
  const valid = (v: string | undefined) => !!v && (v === ALL_CYCLES || extra.includes(v) || cycles.some((c) => c.id === v));
  if (valid(fromUrl)) return fromUrl!;
  if (valid(remembered)) return remembered!;
  return pickCurrentCycle(cycles, today)?.id ?? ALL_CYCLES;
}

export const NO_CYCLE = "sem";

/** Melhorias pertencem ao ciclo cujo periodo contem a data delas (spec 0012). */
export function inCycle<T extends { occurredOn: string }, C extends CyclePeriod & { id: string }>(items: T[], cycles: C[], chosen: string): T[] {
  if (chosen === ALL_CYCLES) return items;
  if (chosen === NO_CYCLE) return items.filter((i) => !cycles.some((c) => periodContains(c, i.occurredOn)));
  const cycle = cycles.find((c) => c.id === chosen);
  return cycle ? items.filter((i) => periodContains(cycle, i.occurredOn)) : items;
}
