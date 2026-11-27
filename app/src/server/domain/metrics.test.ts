import { describe, expect, it } from "vitest";
import { buildCards, compare, comparable, periodDays, sumPeriods, type MetricPoint } from "./metrics";

const pt = (over: Partial<MetricPoint> = {}): MetricPoint => ({
  accountId: "a1",
  metricKey: "VISUALIZACOES",
  source: "Instagram Insights",
  origin: "TOTAL",
  periodStart: "2026-10-01",
  periodEnd: "2026-10-31",
  value: 100,
  ...over,
});
const prev = (over: Partial<MetricPoint> = {}) => pt({ periodStart: "2026-09-01", periodEnd: "2026-09-30", ...over });

describe("periodDays", () => {
  it("conta o primeiro e o ultimo dia", () => {
    expect(periodDays("2026-10-01", "2026-10-31")).toBe(31);
    expect(periodDays("2026-10-05", "2026-10-05")).toBe(1);
  });
});

describe("mes inteiro", () => {
  it("outubro (31 dias) compara com setembro (30 dias); periodo solto de 29 dias nao compara com mes inteiro", () => {
    expect(comparable(pt(), prev())).toBe("OK");
    expect(comparable(pt({ periodStart: "2026-10-03", periodEnd: "2026-10-31" }), prev())).toBe("NAO_EQUIVALENTE");
  });
});

describe("variacao percentual", () => {
  it("(atual - anterior) / anterior x 100, uma casa", () => {
    const r = compare(pt({ value: 150 }), prev({ value: 100 }));
    expect(r).toMatchObject({ status: "OK", deltaPercent: 50 });
    expect(compare(pt({ value: 80 }), prev({ value: 120 }))).toMatchObject({ status: "OK", deltaPercent: -33.3 });
  });
  it("anterior zero ou ausente e N/D, nunca infinito nem 0%", () => {
    expect(compare(pt(), prev({ value: 0 }))).toEqual({ status: "ND", reason: "ANTERIOR_ZERO" });
    expect(compare(pt(), null)).toEqual({ status: "ND", reason: "SEM_ANTERIOR" });
    expect(compare(pt(), undefined)).toEqual({ status: "ND", reason: "SEM_ANTERIOR" });
  });
  it("so compara periodos equivalentes: mesmo tamanho, mesma fonte, mesma origem, mesma conta", () => {
    expect(compare(pt(), prev({ periodStart: "2026-09-15", periodEnd: "2026-09-30" }))).toEqual({ status: "ND", reason: "NAO_EQUIVALENTE" }); // 16 dias vs 31
    expect(compare(pt(), prev({ source: "Outra fonte" }))).toEqual({ status: "ND", reason: "NAO_EQUIVALENTE" });
    expect(compare(pt(), prev({ origin: "PAGO" }))).toEqual({ status: "ND", reason: "NAO_EQUIVALENTE" });
    expect(compare(pt(), prev({ accountId: "a2" }))).toEqual({ status: "ND", reason: "NAO_EQUIVALENTE" });
  });
  it("periodos sobrepostos nao se comparam", () => {
    const overlapping = pt({ periodStart: "2026-10-15", periodEnd: "2026-11-14" });
    expect(comparable(overlapping, pt())).toBe("SOBREPOSTO");
    expect(compare(overlapping, pt())).toEqual({ status: "ND", reason: "SOBREPOSTO" });
  });
});

describe("soma de periodos", () => {
  it("soma metrica aditiva em periodos consecutivos", () => {
    expect(sumPeriods("VISUALIZACOES", [pt({ value: 10 }), prev({ value: 5 })])).toBe(15);
  });
  it("alcance e contas unicas nunca se somam", () => {
    expect(sumPeriods("ALCANCE", [pt({ metricKey: "ALCANCE" }), prev({ metricKey: "ALCANCE" })])).toBeNull();
  });
  it("janelas sobrepostas nao somam", () => {
    expect(sumPeriods("VISUALIZACOES", [pt(), pt({ periodStart: "2026-10-20", periodEnd: "2026-11-19" })])).toBeNull();
  });
  it("seguidores (foto de um dia) nao somam", () => {
    expect(sumPeriods("SEGUIDORES", [pt({ metricKey: "SEGUIDORES", periodStart: "2026-10-31", periodEnd: "2026-10-31" })])).toBeNull();
  });
  it("series diferentes nao somam", () => {
    expect(sumPeriods("VISUALIZACOES", [pt(), prev({ source: "Outra" })])).toBeNull();
  });
});

describe("cartoes do painel", () => {
  it("o mais recente com o equivalente anterior; sem anterior, N/D com motivo", () => {
    const cards = buildCards([pt({ value: 150 }), prev({ value: 100 }), pt({ metricKey: "ALCANCE", value: 40 })]);
    const views = cards.find((c) => c.metricKey === "VISUALIZACOES")!;
    expect(views.current.value).toBe(150);
    expect(views.comparison).toMatchObject({ status: "OK", deltaPercent: 50 });
    const reach = cards.find((c) => c.metricKey === "ALCANCE")!;
    expect(reach.comparison).toEqual({ status: "ND", reason: "SEM_ANTERIOR" });
  });
  it("pula o anterior de tamanho diferente e usa o equivalente mais proximo", () => {
    const cards = buildCards([pt({ value: 90 }), prev({ periodStart: "2026-09-20", periodEnd: "2026-09-30", value: 7 }), prev({ periodStart: "2026-08-01", periodEnd: "2026-08-31", value: 60 })]);
    expect(cards[0].comparison).toMatchObject({ status: "OK", deltaPercent: 50 });
  });
  it("so anterior de tamanho diferente: N/D por nao equivalente", () => {
    const cards = buildCards([pt(), prev({ periodStart: "2026-09-20", periodEnd: "2026-09-30" })]);
    expect(cards[0].comparison).toEqual({ status: "ND", reason: "NAO_EQUIVALENTE" });
  });
});
