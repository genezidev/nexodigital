import { describe, expect, it } from "vitest";
import { centsInWords } from "./amount-in-words";

describe("valor por extenso", () => {
  it.each([
    [100, "um real"],
    [1, "um centavo"],
    [101, "um real e um centavo"],
    [120050, "mil e duzentos reais e cinquenta centavos"],
    [150000, "mil e quinhentos reais"],
    [200000, "dois mil reais"],
    [210000, "dois mil e cem reais"],
    [10000, "cem reais"],
    [10100, "cento e um reais"],
    [123456, "mil duzentos e trinta e quatro reais e cinquenta e seis centavos"],
    [100000000, "um milhão de reais"],
    [200000000, "dois milhões de reais"],
    [150000000, "um milhão e quinhentos mil reais"],
    [99999999, "novecentos e noventa e nove mil novecentos e noventa e nove reais e noventa e nove centavos"],
    [0, "zero reais"],
    [50, "cinquenta centavos"],
  ])("%i -> %s", (cents, text) => expect(centsInWords(cents)).toBe(text));

  it("fora do limite ou invalido devolve null (nao inventa)", () => {
    for (const v of [-1, 1.5, Number.NaN, 100_000_000_000]) expect(centsInWords(v)).toBeNull();
  });
});
