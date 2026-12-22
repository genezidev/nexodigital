import { describe, expect, it } from "vitest";
import { approvalDeadlinePassed, businessDaysBetween } from "@/lib/business-days";

describe("prazo de aprovacao em dias uteis", () => {
  it("enviada na sexta: segunda, terca e quarta sao o prazo; quinta ja pode", () => {
    expect(approvalDeadlinePassed("2026-12-18", "2026-12-23")).toBe(false);
    expect(approvalDeadlinePassed("2026-12-18", "2026-12-24")).toBe(true);
  });
  it("fim de semana nao conta", () => {
    expect(businessDaysBetween("2026-12-18", "2026-12-21")).toBe(0);
    expect(businessDaysBetween("2026-12-19", "2026-12-24")).toBe(3);
  });
  it("no mesmo dia ou antes do envio, zero", () => {
    expect(businessDaysBetween("2026-12-18", "2026-12-18")).toBe(0);
    expect(businessDaysBetween("2026-12-18", "2026-12-10")).toBe(0);
  });
});
