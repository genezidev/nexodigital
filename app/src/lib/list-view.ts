// Busca, pagina e forma de exibir das listas que chegam inteiras do servico (spec 0011, lote 4).
import { parsePeriod, type Period } from "@/lib/period";

export interface ListParams {
  q?: string;
  page: number;
  view: "lista" | "grade";
  period: Period;
}

export function parseListParams(get: (name: string) => string | undefined): ListParams {
  const page = Number(get("page") ?? 1);
  return {
    q: get("q")?.trim().slice(0, 100) || undefined,
    page: Number.isInteger(page) && page > 0 && page <= 10_000 ? page : 1,
    view: get("view") === "grade" ? "grade" : "lista",
    period: parsePeriod(get),
  };
}

const plain = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** Sem diferenciar acento nem maiuscula. */
export function matchesText(q: string | undefined, ...fields: (string | null | undefined)[]): boolean {
  if (!q) return true;
  const needle = plain(q);
  return fields.some((f) => !!f && plain(f).includes(needle));
}

/** Pagina pedida alem do fim cai na ultima, em vez de mostrar uma lista vazia. */
export function slicePage<T>(items: readonly T[], page: number, pageSize: number) {
  const current = Math.min(page, Math.max(1, Math.ceil(items.length / pageSize)));
  return { items: items.slice((current - 1) * pageSize, current * pageSize), page: current, total: items.length };
}

export const LIST_PAGE_SIZE = 12;

export const gridClass = (view: ListParams["view"]) => (view === "grade" ? "grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-2 2xl:grid-cols-3" : "grid grid-cols-[minmax(0,1fr)] gap-4");
