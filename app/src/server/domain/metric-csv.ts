// Leitura e validacao de CSV de indicadores (spec 0005, P1). Puro: recebe texto, devolve linhas validadas e erros linha a
// linha. Nunca grava e nunca inventa valor: celula vazia vira "ausente" (aviso), numero ilegivel vira erro da linha.
import { METRIC_KEYS, metricDef, periodDays } from "@/server/domain/metrics";

export const MAX_CSV_BYTES = 1024 * 1024;
export const MAX_CSV_ROWS = 5000;
export const MAX_PERIOD_DAYS = 400;

export type CsvParse = { ok: true; headers: string[]; rows: string[][]; delimiter: string } | { ok: false; error: string };

function detectDelimiter(firstLine: string): string {
  const counts = [",", ";", "\t"].map((d) => [d, firstLine.split(d).length - 1] as const);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ",";
}

/** CSV com aspas (RFC 4180), BOM, CRLF e delimitador virgula, ponto e virgula ou tab. A primeira linha e o cabecalho. */
export function parseCsv(text: string): CsvParse {
  if (text.length > MAX_CSV_BYTES) return { ok: false, error: "O arquivo é grande demais (máximo 1 MB)." };
  const clean = text.replace(/^﻿/, "");
  if (!clean.trim()) return { ok: false, error: "O arquivo está vazio." };
  const delimiter = detectDelimiter(clean.split(/\r?\n/, 1)[0]);
  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let inQuotes = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"' && field === "") inQuotes = true;
    else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else field += ch;
  }
  if (inQuotes) return { ok: false, error: "Há aspas sem fechar no arquivo." };
  row.push(field);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  if (rows.length < 2) return { ok: false, error: "O arquivo precisa de um cabeçalho e ao menos uma linha de dados." };
  if (rows.length - 1 > MAX_CSV_ROWS) return { ok: false, error: `O arquivo tem linhas demais (máximo ${MAX_CSV_ROWS}).` };
  const headers = rows[0].map((h) => h.trim());
  if (headers.some((h) => h === "") || new Set(headers.map((h) => h.toLowerCase())).size !== headers.length) {
    return { ok: false, error: "O cabeçalho tem coluna sem nome ou repetida." };
  }
  return { ok: true, headers, rows: rows.slice(1), delimiter };
}

/**
 * Numero no formato brasileiro ou internacional. Regras: com virgula, a virgula e o decimal e os pontos sao milhar
 * ("1.234,5"); so com pontos, "4.777" e "1.234.567" sao milhar (3 digitos apos cada ponto) e "12.5" e decimal. "%" e
 * espaco sao ignorados. Negativo, texto e "N/A" dao null.
 */
export function parseNumber(raw: string): number | null {
  const s = raw.trim().replace(/\s+/g, "").replace(/%$/, "");
  if (!s) return null;
  let normalized: string;
  if (/^\d+$/.test(s)) normalized = s;
  else if (/^\d{1,3}(\.\d{3})*,\d+$/.test(s) || /^\d+,\d+$/.test(s)) normalized = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) normalized = s.replace(/\./g, "");
  else if (/^\d+\.\d+$/.test(s)) normalized = s;
  else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) normalized = s.replace(/,/g, "");
  else return null;
  const n = Number(normalized);
  return Number.isFinite(n) && n >= 0 && n <= 1e12 ? n : null;
}

/** AAAA-MM-DD ou DD/MM/AAAA, data de calendario real; senao null. */
export function parseDate(raw: string): string | null {
  const s = raw.trim();
  let y: string, m: string, d: string;
  let match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (match) [, y, m, d] = match;
  else if ((match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s))) [, d, m, y] = match;
  else return null;
  const iso = `${y}-${m}-${d}`;
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso) return null;
  return iso;
}

// ---------- Mapeamento e validacao ----------

export interface ColumnMapping {
  /** Cabecalho da coluna com a metrica (valores = chave do catalogo ou o rotulo); ou null se usar `fixedMetric`. */
  metric: string | null;
  fixedMetric: string | null;
  periodStart: string;
  /** null = o periodo e um dia so (snapshot, como "seguidores"). */
  periodEnd: string | null;
  value: string;
}

export interface ParsedRow {
  line: number;
  metricKey: string;
  periodStart: string;
  periodEnd: string;
  value: number;
}

export interface RowIssue {
  line: number;
  message: string;
}

export interface ValidatedCsv {
  rows: ParsedRow[];
  errors: RowIssue[];
  /** Linhas com valor vazio: ficam "nao informado", nao viram zero. */
  absent: number;
  /** Mesma metrica e periodo duas vezes no arquivo (a primeira vale; as outras sao avisadas). */
  duplicates: number;
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "");
const LABEL_TO_KEY = new Map<string, string>();
for (const key of METRIC_KEYS) {
  LABEL_TO_KEY.set(norm(key), key);
  LABEL_TO_KEY.set(norm(metricDef(key)!.label), key);
}
export const metricFromText = (raw: string): string | null => LABEL_TO_KEY.get(norm(raw)) ?? null;

export function validateRows(headers: string[], rows: string[][], map: ColumnMapping, today: string): { ok: true; result: ValidatedCsv } | { ok: false; error: string } {
  const idx = (name: string | null) => (name === null ? -1 : headers.indexOf(name));
  const iMetric = idx(map.metric);
  const iStart = idx(map.periodStart);
  const iEnd = idx(map.periodEnd);
  const iValue = idx(map.value);
  if (iStart < 0 || iValue < 0) return { ok: false, error: "Escolha as colunas de data e de valor." };
  if (map.metric !== null && iMetric < 0) return { ok: false, error: "A coluna da métrica não existe no arquivo." };
  if (map.periodEnd !== null && iEnd < 0) return { ok: false, error: "A coluna de fim do período não existe no arquivo." };
  if (map.metric === null && (!map.fixedMetric || !metricDef(map.fixedMetric))) return { ok: false, error: "Escolha a métrica." };

  const out: ValidatedCsv = { rows: [], errors: [], absent: 0, duplicates: 0 };
  const seen = new Set<string>();
  rows.forEach((cells, n) => {
    const line = n + 2; // linha 1 e o cabecalho
    const issue = (message: string) => out.errors.push({ line, message });
    const metricKey = map.metric === null ? map.fixedMetric! : metricFromText(cells[iMetric] ?? "");
    if (!metricKey) return issue(`Métrica desconhecida: "${(cells[iMetric] ?? "").slice(0, 40)}".`);
    const def = metricDef(metricKey)!;
    const start = parseDate(cells[iStart] ?? "");
    if (!start) return issue("Data de início inválida (use AAAA-MM-DD ou DD/MM/AAAA).");
    const end = map.periodEnd === null ? start : parseDate(cells[iEnd] ?? "");
    if (!end) return issue("Data de fim inválida (use AAAA-MM-DD ou DD/MM/AAAA).");
    if (end < start) return issue("O fim do período é anterior ao início.");
    if (end > today) return issue("O período termina no futuro.");
    if (periodDays(start, end) > MAX_PERIOD_DAYS) return issue(`O período passa de ${MAX_PERIOD_DAYS} dias.`);
    if (def.kind === "SNAPSHOT" && start !== end) return issue(`${def.label} é uma foto de um dia: início e fim precisam ser iguais.`);
    const rawValue = (cells[iValue] ?? "").trim();
    if (rawValue === "") {
      out.absent += 1;
      return;
    }
    const value = parseNumber(rawValue);
    if (value === null) return issue(`Valor ilegível: "${rawValue.slice(0, 30)}".`);
    if (def.unit === "CONTAGEM" && !Number.isInteger(value)) return issue(`${def.label} precisa ser um número inteiro.`);
    const key = `${metricKey}|${start}|${end}`;
    if (seen.has(key)) {
      out.duplicates += 1;
      return;
    }
    seen.add(key);
    out.rows.push({ line, metricKey, periodStart: start, periodEnd: end, value });
  });
  return { ok: true, result: out };
}
