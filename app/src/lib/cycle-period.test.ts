import { describe, expect, it } from "vitest";
import { cycleLabel, periodContains, periodFor, pickCurrentCycle } from "@/lib/cycle-period";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const p = (y: number, m: number, d: number) => {
  const r = periodFor(y, m, d);
  return [iso(r.startsOn), iso(r.endsOn)];
};

describe("periodo do ciclo pela mensalidade", () => {
  it("vai do dia da mensalidade ate a vespera do mes seguinte", () => {
    expect(p(2026, 12, 10)).toEqual(["2026-12-10", "2027-01-09"]);
  });
  it("dia 1 e o mes do calendario", () => {
    expect(p(2027, 2, 1)).toEqual(["2027-02-01", "2027-02-28"]);
  });
  it("dia 31 usa o ultimo dia nos meses curtos, sem buraco entre ciclos", () => {
    expect(p(2027, 1, 31)).toEqual(["2027-01-31", "2027-02-27"]);
    expect(p(2027, 2, 31)).toEqual(["2027-02-28", "2027-03-30"]);
  });
  it("aceita data do mes seguinte dentro do periodo", () => {
    const c = periodFor(2026, 12, 10);
    expect(periodContains(c, "2027-01-02")).toBe(true);
    expect(periodContains(c, "2027-01-10")).toBe(false);
    expect(cycleLabel({ year: 2026, month: 12, ...c })).toBe("12/2026 (10/12 a 09/01)");
  });
  it("escolhe o ciclo de hoje, senao o ultimo iniciado, senao o primeiro futuro", () => {
    const nov = { id: "n", ...periodFor(2026, 11, 10) };
    const dez = { id: "d", ...periodFor(2026, 12, 10) };
    expect(pickCurrentCycle([nov, dez], "2027-01-05")?.id).toBe("d");
    expect(pickCurrentCycle([nov, dez], "2027-03-05")?.id).toBe("d");
    expect(pickCurrentCycle([nov, dez], "2026-01-05")?.id).toBe("n");
    expect(pickCurrentCycle([], "2026-01-05")).toBeNull();
  });
});
