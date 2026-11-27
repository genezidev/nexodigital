import { describe, expect, it } from "vitest";
import { parseCsv, parseDate, parseNumber, validateRows, type ColumnMapping } from "./metric-csv";

describe("parseNumber (pt-BR)", () => {
  it.each([
    ["4.777", 4777],
    ["1.234.567", 1234567],
    ["1.234,56", 1234.56],
    ["12,5%", 12.5],
    ["12.5", 12.5],
    ["6020", 6020],
    ["1,234", 1.234],
    [" 42 ", 42],
  ])("%s -> %s", (raw, expected) => {
    expect(parseNumber(raw)).toBe(expected);
  });
  it("texto, negativo, vazio e N/A nao viram numero", () => {
    for (const raw of ["", "N/A", "abc", "-5", "1.2.3", "12,3,4", "∞"]) expect(parseNumber(raw), raw).toBeNull();
  });
});

describe("parseDate", () => {
  it("aceita ISO e DD/MM/AAAA e recusa data inexistente", () => {
    expect(parseDate("2026-10-31")).toBe("2026-10-31");
    expect(parseDate("31/10/2026")).toBe("2026-10-31");
    expect(parseDate("31/02/2026")).toBeNull();
    expect(parseDate("2026-13-01")).toBeNull();
    expect(parseDate("10/31/2026")).toBeNull();
    expect(parseDate("ontem")).toBeNull();
  });
});

describe("parseCsv", () => {
  it("le BOM, aspas, ponto e virgula e CRLF", () => {
    const r = parseCsv('﻿metrica;inicio;valor\r\n"Visualizações";01/10/2026;"6.020"\r\n');
    expect(r).toMatchObject({ ok: true, delimiter: ";", headers: ["metrica", "inicio", "valor"] });
    if (r.ok) expect(r.rows).toEqual([["Visualizações", "01/10/2026", "6.020"]]);
  });
  it("virgula dentro de aspas nao divide a coluna", () => {
    const r = parseCsv('a,b\n"1,5",2');
    if (r.ok) expect(r.rows[0]).toEqual(["1,5", "2"]);
    else throw new Error("falhou");
  });
  it("recusa vazio, so cabecalho, cabecalho repetido e aspas abertas", () => {
    expect(parseCsv("")).toMatchObject({ ok: false });
    expect(parseCsv("a,b")).toMatchObject({ ok: false });
    expect(parseCsv("a,a\n1,2")).toMatchObject({ ok: false });
    expect(parseCsv('a,b\n"1,2')).toMatchObject({ ok: false });
  });
  it("recusa arquivo grande demais", () => {
    expect(parseCsv("a,b\n" + "x".repeat(1024 * 1024 + 1))).toMatchObject({ ok: false });
  });
});

const map: ColumnMapping = { metric: "metrica", fixedMetric: null, periodStart: "inicio", periodEnd: "fim", value: "valor" };
const headers = ["metrica", "inicio", "fim", "valor"];
const today = "2026-11-27";

describe("validateRows", () => {
  it("valida linha a linha: erros nao impedem as linhas boas e dizem a linha e o motivo", () => {
    const r = validateRows(
      headers,
      [
        ["Visualizações", "2026-10-01", "2026-10-31", "6.020"],
        ["Visualizacoes", "2026-13-01", "2026-10-31", "10"], // data invalida
        ["Metrica Inventada", "2026-10-01", "2026-10-31", "10"],
        ["Alcance", "2026-10-01", "2026-10-31", "abc"],
        ["Alcance", "2026-10-31", "2026-10-01", "5"], // fim antes do inicio
        ["Alcance", "2026-10-01", "2026-12-31", "5"], // futuro
        ["Curtidas", "2026-10-01", "2026-10-31", "12,5"], // contagem nao inteira
      ],
      map,
      today,
    );
    if (!r.ok) throw new Error(r.error);
    expect(r.result.rows).toEqual([{ line: 2, metricKey: "VISUALIZACOES", periodStart: "2026-10-01", periodEnd: "2026-10-31", value: 6020 }]);
    expect(r.result.errors.map((e) => e.line)).toEqual([3, 4, 5, 6, 7, 8]);
    expect(r.result.errors[0].message).toContain("início");
  });
  it("valor vazio e AUSENTE (contado a parte), nunca zero", () => {
    const r = validateRows(headers, [["Alcance", "2026-10-01", "2026-10-31", ""]], map, today);
    if (!r.ok) throw new Error(r.error);
    expect(r.result.rows).toEqual([]);
    expect(r.result.absent).toBe(1);
    expect(r.result.errors).toEqual([]);
  });
  it("zero informado e zero; repetido no arquivo e avisado e a primeira vale", () => {
    const r = validateRows(headers, [["Alcance", "2026-10-01", "2026-10-31", "0"], ["Alcance", "2026-10-01", "2026-10-31", "9"]], map, today);
    if (!r.ok) throw new Error(r.error);
    expect(r.result.rows).toHaveLength(1);
    expect(r.result.rows[0].value).toBe(0);
    expect(r.result.duplicates).toBe(1);
  });
  it("seguidores e foto de um dia; sem coluna de fim, o periodo e um dia", () => {
    const m: ColumnMapping = { metric: null, fixedMetric: "SEGUIDORES", periodStart: "data", periodEnd: null, value: "total" };
    const ok = validateRows(["data", "total"], [["2026-10-31", "4.777"]], m, today);
    if (!ok.ok) throw new Error(ok.error);
    expect(ok.result.rows[0]).toMatchObject({ periodStart: "2026-10-31", periodEnd: "2026-10-31", value: 4777 });
    const bad = validateRows(headers, [["Seguidores", "2026-10-01", "2026-10-31", "4777"]], map, today);
    if (!bad.ok) throw new Error(bad.error);
    expect(bad.result.errors[0].message).toContain("foto de um dia");
  });
  it("mapeamento invalido e recusado antes de ler as linhas", () => {
    expect(validateRows(headers, [], { ...map, value: "nao-existe" }, today)).toMatchObject({ ok: false });
    expect(validateRows(headers, [], { ...map, metric: null, fixedMetric: "NADA" }, today)).toMatchObject({ ok: false });
  });
});
