import { describe, expect, it } from "vitest";
import { matchesText, parseListParams, slicePage } from "@/lib/list-view";
import { inPeriod, parsePeriod, previousWeek, weekStart } from "@/lib/period";

const from = (o: Record<string, string>) => (k: string) => o[k];

describe("periodo", () => {
  it("mes vai do primeiro ao ultimo dia", () => {
    expect(parsePeriod(from({ mes: "2028-02" }))).toMatchObject({ mode: "mes", from: "2028-02-01", to: "2028-02-29" });
  });
  it("semana vai de segunda a domingo", () => {
    expect(parsePeriod(from({ semana: "2026-12-27" }))).toMatchObject({ mode: "semana", from: "2026-12-21", to: "2026-12-27" });
    expect(weekStart("2026-12-21")).toBe("2026-12-21");
    expect(previousWeek("2026-12-22")).toBe("2026-12-14");
  });
  it("datas ganham e invertidas sao desviradas", () => {
    expect(parsePeriod(from({ de: "2026-12-10", ate: "2026-12-01", mes: "2026-01" }))).toMatchObject({ mode: "datas", from: "2026-12-01", to: "2026-12-10" });
  });
  it("valor invalido e ignorado", () => {
    expect(parsePeriod(from({ mes: "2026-13", semana: "x", de: "2026-02-30" })).mode).toBe("tudo");
  });
  it("intervalo que encosta no periodo entra", () => {
    const p = parsePeriod(from({ mes: "2026-12" }));
    expect(inPeriod(p, "2026-11-20", "2026-12-01")).toBe(true);
    expect(inPeriod(p, "2026-11-01", "2026-11-30")).toBe(false);
    expect(inPeriod(p, "2027-01-01")).toBe(false);
    expect(inPeriod(p, "2026-01-01", null)).toBe(true);
    expect(inPeriod(p, null, null)).toBe(false);
    expect(inPeriod(parsePeriod(from({})), null, null)).toBe(true);
  });
});

describe("lista", () => {
  it("busca ignora acento e maiuscula", () => {
    expect(matchesText("reuniao", "Ata da Reunião")).toBe(true);
    expect(matchesText("xyz", "abc", null)).toBe(false);
    expect(matchesText(undefined, null)).toBe(true);
  });
  it("pagina alem do fim cai na ultima", () => {
    expect(slicePage([1, 2, 3], 9, 2)).toEqual({ items: [3], page: 2, total: 3 });
    expect(slicePage([], 3, 2)).toEqual({ items: [], page: 1, total: 0 });
  });
  it("parametros invalidos caem no padrao", () => {
    expect(parseListParams(from({ page: "-1", view: "x" }))).toMatchObject({ page: 1, view: "lista" });
  });
});
