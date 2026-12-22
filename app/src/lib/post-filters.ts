import type { ContentFormat } from "@/generated/prisma/enums";
import { FORMAT_LABEL } from "@/lib/labels";

/** Filtros de "Meus posts" vindos da URL; valor invalido e ignorado (nunca erro). */
export interface PostFilters {
  kind?: "pacote" | "bonus";
  cycleId?: string;
  format?: ContentFormat;
  q?: string;
  page: number;
  view: "lista" | "cards";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parsePostFilters(get: (name: string) => string | undefined): PostFilters {
  const kind = get("tipo");
  const cycle = get("cycle");
  const format = get("format");
  const q = get("q")?.trim().slice(0, 100);
  const page = Number(get("page") ?? 1);
  return {
    kind: kind === "bonus" || kind === "pacote" ? kind : undefined,
    cycleId: cycle && UUID.test(cycle) ? cycle : undefined,
    format: format && Object.hasOwn(FORMAT_LABEL, format) ? (format as ContentFormat) : undefined,
    q: q || undefined,
    page: Number.isInteger(page) && page > 0 && page <= 10_000 ? page : 1,
    view: get("view") === "cards" ? "cards" : "lista",
  };
}
