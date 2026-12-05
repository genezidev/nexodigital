import { describe, expect, it } from "vitest";
import { canMove, isFrozen, nextStatuses, visibleToClient } from "./improvement-state";

describe("maquina de status das melhorias", () => {
  it("planejada e em andamento seguem para concluida ou cancelada; concluida e final; cancelada so volta a planejada", () => {
    expect(canMove("PLANEJADA", "EM_ANDAMENTO")).toBe(true);
    expect(canMove("EM_ANDAMENTO", "CONCLUIDA")).toBe(true);
    expect(canMove("PLANEJADA", "CONCLUIDA")).toBe(true);
    expect(nextStatuses("CONCLUIDA")).toEqual([]);
    expect(canMove("CONCLUIDA", "PLANEJADA")).toBe(false);
    expect(canMove("CANCELADA", "CONCLUIDA")).toBe(false);
    expect(canMove("CANCELADA", "PLANEJADA")).toBe(true);
    expect(canMove("PLANEJADA", "PLANEJADA")).toBe(false);
  });
  it("o cliente ve o que esta compartilhado, menos cancelada", () => {
    expect(visibleToClient({ status: "CONCLUIDA", visibility: "COMPARTILHADO" })).toBe(true);
    expect(visibleToClient({ status: "CONCLUIDA", visibility: "INTERNO" })).toBe(false);
    expect(visibleToClient({ status: "PLANEJADA", visibility: "COMPARTILHADO" })).toBe(true);
    expect(visibleToClient({ status: "EM_ANDAMENTO", visibility: "COMPARTILHADO" })).toBe(true);
    expect(visibleToClient({ status: "CANCELADA", visibility: "COMPARTILHADO" })).toBe(false);
  });
  it("so concluida e compartilhada fica congelada", () => {
    expect(isFrozen({ status: "CONCLUIDA", visibility: "COMPARTILHADO" })).toBe(true);
    expect(isFrozen({ status: "CONCLUIDA", visibility: "INTERNO" })).toBe(false);
  });
});
