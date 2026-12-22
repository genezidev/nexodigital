import { describe, expect, it } from "vitest";
import { ALL_CYCLES, NO_CYCLE, chooseCycle, inCycle } from "@/lib/cycle-choice";
import { periodFor } from "@/lib/cycle-period";

const nov = { id: "n", year: 2026, month: 11, ...periodFor(2026, 11, 10) };
const dez = { id: "d", year: 2026, month: 12, ...periodFor(2026, 12, 10) };
const items = [{ occurredOn: "2026-11-30" }, { occurredOn: "2027-01-02" }, { occurredOn: "2026-01-01" }];

describe("escolha de ciclo", () => {
  it("URL vence o lembrado; lembrado vence o de hoje; valor desconhecido e ignorado", () => {
    expect(chooseCycle([dez, nov], "2027-01-02", "n", "d")).toBe("n");
    expect(chooseCycle([dez, nov], "2027-01-02", undefined, "n")).toBe("n");
    expect(chooseCycle([dez, nov], "2027-01-02", "xx", "yy")).toBe("d");
    expect(chooseCycle([dez, nov], "2027-01-02", ALL_CYCLES, "n")).toBe(ALL_CYCLES);
    expect(chooseCycle([], "2027-01-02", undefined, undefined)).toBe(ALL_CYCLES);
  });
  it("melhoria entra no ciclo pela data", () => {
    expect(inCycle(items, [dez, nov], "n")).toEqual([items[0]]);
    expect(inCycle(items, [dez, nov], "d")).toEqual([items[1]]);
    expect(inCycle(items, [dez, nov], NO_CYCLE)).toEqual([items[2]]);
    expect(inCycle(items, [dez, nov], ALL_CYCLES)).toHaveLength(3);
  });
});
