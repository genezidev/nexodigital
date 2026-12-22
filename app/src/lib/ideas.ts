// Banco de ideias (spec 0012): formatos e filtros vindos da URL (valor invalido e ignorado).

export const IDEA_FORMATS = ["POST", "CARROSSEL", "STORY", "REEL", "REEL_HUMANIZADO", "REEL_ANIMADO"] as const;
export type IdeaFormat = (typeof IDEA_FORMATS)[number];

export const IDEA_FORMAT_LABEL: Record<IdeaFormat, string> = {
  POST: "Post (arte)",
  CARROSSEL: "Carrossel",
  STORY: "Story",
  REEL: "Reel",
  REEL_HUMANIZADO: "Reel humanizado",
  REEL_ANIMADO: "Reel animado",
};

export interface IdeaFilters {
  status?: "disponivel" | "usada";
  format?: IdeaFormat;
  cycleId?: string;
  by?: "AGENCY" | "CLIENT";
  q?: string;
  page: number;
  view: "lista" | "cards";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseIdeaFilters(get: (name: string) => string | undefined): IdeaFilters {
  const status = get("situacao");
  const format = get("format");
  const cycle = get("cycle");
  const by = get("quem");
  const q = get("q")?.trim().slice(0, 100);
  const page = Number(get("page") ?? 1);
  return {
    status: status === "disponivel" || status === "usada" ? status : undefined,
    format: (IDEA_FORMATS as readonly string[]).includes(format ?? "") ? (format as IdeaFormat) : undefined,
    cycleId: cycle && UUID.test(cycle) ? cycle : undefined,
    by: by === "AGENCY" || by === "CLIENT" ? by : undefined,
    q: q || undefined,
    page: Number.isInteger(page) && page > 0 && page <= 10_000 ? page : 1,
    view: get("view") === "cards" ? "cards" : "lista",
  };
}
