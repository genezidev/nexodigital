// Regras puras dos indicadores (spec 0005, P1). Nada aqui le o banco nem o relogio.
// Principios: dado ausente e "nao informado" (nunca zero); so se compara periodo equivalente (mesma conta, metrica,
// fonte, origem e tamanho, sem sobreposicao); alcance e contas unicas nunca se somam entre periodos.

export type MetricKind = "SNAPSHOT" | "PERIODO";
export type MetricUnit = "CONTAGEM" | "PERCENTUAL";
export type MetricOrigin = "ORGANICO" | "PAGO" | "TOTAL" | "NAO_INFORMADO";

export interface MetricDef {
  key: string;
  label: string;
  kind: MetricKind;
  unit: MetricUnit;
  /** Pode somar periodos consecutivos? Alcance e contas unicas nao: a mesma pessoa conta uma vez por janela. */
  additive: boolean;
  definition: string;
}

// Catalogo fechado: a chave e o que o banco aceita (CHECK). Definicoes em palavras simples para o relatorio do cliente.
export const METRIC_CATALOG: readonly MetricDef[] = [
  { key: "SEGUIDORES", label: "Seguidores", kind: "SNAPSHOT", unit: "CONTAGEM", additive: false, definition: "Total de seguidores no dia da coleta." },
  { key: "VISUALIZACOES", label: "Visualizações", kind: "PERIODO", unit: "CONTAGEM", additive: true, definition: "Quantas vezes o conteúdo foi exibido no período (a mesma pessoa pode contar mais de uma vez)." },
  { key: "ALCANCE", label: "Alcance (contas únicas)", kind: "PERIODO", unit: "CONTAGEM", additive: false, definition: "Contas diferentes que viram o conteúdo no período. Não some períodos." },
  { key: "INTERACOES", label: "Interações", kind: "PERIODO", unit: "CONTAGEM", additive: true, definition: "Curtidas, comentários, compartilhamentos e salvamentos somados, como a fonte informa." },
  { key: "CURTIDAS", label: "Curtidas", kind: "PERIODO", unit: "CONTAGEM", additive: true, definition: "Curtidas recebidas no período." },
  { key: "COMENTARIOS", label: "Comentários", kind: "PERIODO", unit: "CONTAGEM", additive: true, definition: "Comentários recebidos no período." },
  { key: "COMPARTILHAMENTOS", label: "Compartilhamentos", kind: "PERIODO", unit: "CONTAGEM", additive: true, definition: "Compartilhamentos no período." },
  { key: "SALVAMENTOS", label: "Salvamentos", kind: "PERIODO", unit: "CONTAGEM", additive: true, definition: "Salvamentos no período." },
  { key: "VISITAS_PERFIL", label: "Visitas ao perfil", kind: "PERIODO", unit: "CONTAGEM", additive: true, definition: "Visitas ao perfil no período." },
  { key: "CLIQUES_LINK", label: "Cliques no link", kind: "PERIODO", unit: "CONTAGEM", additive: true, definition: "Cliques no link do perfil. Clique não é lead nem venda." },
  { key: "PUBLICACOES", label: "Publicações", kind: "PERIODO", unit: "CONTAGEM", additive: true, definition: "Quantidade de publicações feitas no período." },
  { key: "TAXA_ENGAJAMENTO", label: "Taxa de engajamento", kind: "PERIODO", unit: "PERCENTUAL", additive: false, definition: "Interações divididas pelo alcance do mesmo período, quando a fonte informa assim." },
];

const BY_KEY = new Map(METRIC_CATALOG.map((m) => [m.key, m]));
export const METRIC_KEYS = METRIC_CATALOG.map((m) => m.key) as [string, ...string[]];
export const metricDef = (key: string): MetricDef | undefined => BY_KEY.get(key);

export const ORIGIN_LABEL: Record<MetricOrigin, string> = { ORGANICO: "Orgânico", PAGO: "Pago", TOTAL: "Total", NAO_INFORMADO: "Não informado" };

// ---------- Datas (AAAA-MM-DD, civis) ----------

const DAY = 86_400_000;
const dayNumber = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY);

/** Quantidade de dias do periodo, contando o primeiro e o ultimo. */
export function periodDays(start: string, end: string): number {
  return dayNumber(end) - dayNumber(start) + 1;
}

/** Mes de calendario inteiro (do dia 1 ao ultimo dia): outubro (31 dias) e comparavel com setembro (30 dias). */
export function isFullMonth(start: string, end: string): boolean {
  if (!start.endsWith("-01") || start.slice(0, 7) !== end.slice(0, 7)) return false;
  const [y, m] = start.split("-").map(Number);
  return end === `${start.slice(0, 7)}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
}

export function periodsOverlap(a: { start: string; end: string }, b: { start: string; end: string }): boolean {
  return a.start <= b.end && b.start <= a.end;
}

// ---------- Comparacao ----------

export interface MetricPoint {
  accountId: string;
  metricKey: string;
  source: string;
  origin: MetricOrigin;
  periodStart: string;
  periodEnd: string;
  value: number;
}

export type Comparison =
  | { status: "OK"; previous: MetricPoint; deltaPercent: number }
  | { status: "ND"; reason: "SEM_ANTERIOR" | "ANTERIOR_ZERO" | "NAO_EQUIVALENTE" | "SOBREPOSTO" };

const sameSeries = (a: MetricPoint, b: MetricPoint) => a.accountId === b.accountId && a.metricKey === b.metricKey && a.source === b.source && a.origin === b.origin;

/** Comparaveis: mesma serie, mesmo tamanho em dias (ou ambos meses inteiros) e sem sobreposicao. */
export function comparable(current: MetricPoint, previous: MetricPoint): "OK" | "NAO_EQUIVALENTE" | "SOBREPOSTO" {
  if (!sameSeries(current, previous)) return "NAO_EQUIVALENTE";
  const sameLength = periodDays(current.periodStart, current.periodEnd) === periodDays(previous.periodStart, previous.periodEnd);
  if (!sameLength && !(isFullMonth(current.periodStart, current.periodEnd) && isFullMonth(previous.periodStart, previous.periodEnd))) return "NAO_EQUIVALENTE";
  if (periodsOverlap({ start: current.periodStart, end: current.periodEnd }, { start: previous.periodStart, end: previous.periodEnd })) return "SOBREPOSTO";
  if (previous.periodEnd >= current.periodStart) return "SOBREPOSTO";
  return "OK";
}

/** Variacao = (atual - anterior) / anterior x 100, com uma casa, so se anterior > 0; senao N/D. */
export function compare(current: MetricPoint, previous: MetricPoint | null | undefined): Comparison {
  if (!previous) return { status: "ND", reason: "SEM_ANTERIOR" };
  const c = comparable(current, previous);
  if (c !== "OK") return { status: "ND", reason: c };
  if (!(previous.value > 0)) return { status: "ND", reason: "ANTERIOR_ZERO" };
  const pct = ((current.value - previous.value) / previous.value) * 100;
  return { status: "OK", previous, deltaPercent: Math.round(pct * 10) / 10 };
}

/** Soma de periodos de uma metrica: so metricas aditivas e periodos sem sobreposicao; senao devolve null (nunca soma errado). */
export function sumPeriods(key: string, points: readonly MetricPoint[]): number | null {
  const def = metricDef(key);
  if (!def || !def.additive || def.kind !== "PERIODO" || points.length === 0) return null;
  const sorted = [...points].sort((a, b) => (a.periodStart < b.periodStart ? -1 : 1));
  for (let i = 0; i < sorted.length; i++) {
    if (sorted[i].metricKey !== key || !sameSeries(sorted[0], sorted[i])) return null;
    if (i > 0 && periodsOverlap({ start: sorted[i - 1].periodStart, end: sorted[i - 1].periodEnd }, { start: sorted[i].periodStart, end: sorted[i].periodEnd })) return null;
  }
  return sorted.reduce((s, p) => s + p.value, 0);
}

// ---------- Cartoes do painel ----------

export interface MetricCard {
  accountId: string;
  metricKey: string;
  source: string;
  origin: MetricOrigin;
  current: MetricPoint;
  comparison: Comparison;
}

/**
 * Para cada serie (conta, metrica, fonte, origem), o ponto mais recente e a comparacao com o ponto equivalente imediatamente
 * anterior (mesmo tamanho, sem sobreposicao). Sem equivalente a variacao e "N/D" com o motivo; nunca se inventa um numero.
 */
export function buildCards(points: readonly MetricPoint[]): MetricCard[] {
  const groups = new Map<string, MetricPoint[]>();
  for (const p of points) {
    const k = `${p.accountId}|${p.metricKey}|${p.source}|${p.origin}`;
    const list = groups.get(k);
    if (list) list.push(p);
    else groups.set(k, [p]);
  }
  const cards: MetricCard[] = [];
  for (const list of groups.values()) {
    list.sort((a, b) => (a.periodEnd === b.periodEnd ? (a.periodStart < b.periodStart ? 1 : -1) : a.periodEnd < b.periodEnd ? 1 : -1));
    const current = list[0];
    const previous = list.slice(1).find((p) => comparable(current, p) === "OK") ?? null;
    const reason = previous ? null : list.length > 1 ? (list.slice(1).some((p) => comparable(current, p) === "SOBREPOSTO") ? "SOBREPOSTO" : "NAO_EQUIVALENTE") : "SEM_ANTERIOR";
    cards.push({
      accountId: current.accountId,
      metricKey: current.metricKey,
      source: current.source,
      origin: current.origin,
      current,
      comparison: previous ? compare(current, previous) : { status: "ND", reason: reason as "SEM_ANTERIOR" | "NAO_EQUIVALENTE" | "SOBREPOSTO" },
    });
  }
  return cards.sort((a, b) => a.metricKey.localeCompare(b.metricKey) || a.accountId.localeCompare(b.accountId));
}

export const ND_TEXT: Record<Extract<Comparison, { status: "ND" }>["reason"], string> = {
  SEM_ANTERIOR: "Sem período anterior para comparar.",
  ANTERIOR_ZERO: "Período anterior sem valor maior que zero.",
  NAO_EQUIVALENTE: "Período anterior de tamanho ou fonte diferente.",
  SOBREPOSTO: "Os períodos se sobrepõem.",
};
