import { describe, expect, it } from "vitest";
import { localDate } from "./local-date";

describe("localDate", () => {
  // A primeira consulta de fuso carrega os dados de fuso do Node e, com a maquina ocupada, passou de 5 s uma vez: prazo maior.
  it("usa o fuso, nao o UTC: 01:00 UTC ainda e o dia anterior em Maceio", { timeout: 30_000 }, () => {
    expect(localDate(new Date("2026-11-28T01:00:00Z"), "America/Maceio")).toBe("2026-11-27");
    expect(localDate(new Date("2026-11-28T03:00:00Z"), "America/Maceio")).toBe("2026-11-28");
  });
  it("fuso invalido nao lanca", () => {
    expect(localDate(new Date("2026-11-28T12:00:00Z"), "Nada/Existe")).toBe("2026-11-28");
  });
});
