import { describe, expect, it } from "vitest";
import { buildPixPayload, crc16, maskPixKey, normalizePixKey, pixText, pixTxid } from "./pix-brcode";

describe("CRC16 do BR Code", () => {
  it("vetor conhecido do CRC16/CCITT-FALSE: 123456789 -> 29B1", () => expect(crc16("123456789")).toBe("29B1"));
  it("exemplo do manual do Banco Central (chave aleatoria, sem valor): CRC 1D3D", () => {
    const body = "00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***6304";
    expect(crc16(body)).toBe("1D3D");
  });
});

describe("PIX copia e cola da cobranca", () => {
  const input = { key: "123e4567-e12b-12d1-a456-426655440000", beneficiary: "Nexo Digital Ltda", city: "Maceió", amountCents: 70000, txid: pixTxid("6832f1aa-0000-4000-8000-000000000001") };

  it("traz chave, valor com duas casas, beneficiario, cidade e identificador, e termina com CRC valido", () => {
    const code = buildPixPayload(input);
    expect(code.startsWith("000201")).toBe(true);
    expect(code).toContain("br.gov.bcb.pix0136123e4567-e12b-12d1-a456-426655440000");
    expect(code).toContain("5406700.00");
    expect(code).toContain("5917NEXO DIGITAL LTDA");
    expect(code).toContain("6006MACEIO");
    expect(code).toContain(`0516${input.txid}`);
    expect(code).toContain("5303986");
    expect(code.slice(-8, -4)).toBe("6304");
    expect(code.slice(-4)).toBe(crc16(code.slice(0, -4)));
  });

  it("valores quebrados e pequenos viram reais com centavos certos", () => {
    expect(buildPixPayload({ ...input, amountCents: 5 })).toContain("54040.05");
    expect(buildPixPayload({ ...input, amountCents: 120050 })).toContain("54071200.50");
    expect(buildPixPayload({ ...input, amountCents: 100 })).toContain("54041.00");
  });

  it("recusa valor invalido, identificador fora do padrao e dados faltando (nunca gera codigo vazio)", () => {
    for (const amountCents of [0, -1, 1.5, Number.NaN]) expect(() => buildPixPayload({ ...input, amountCents })).toThrow();
    for (const txid of ["", "com espaco", "a-b", "x".repeat(26)]) expect(() => buildPixPayload({ ...input, txid })).toThrow();
    expect(() => buildPixPayload({ ...input, key: "" })).toThrow();
    expect(() => buildPixPayload({ ...input, beneficiary: "   " })).toThrow();
    expect(() => buildPixPayload({ ...input, city: "" })).toThrow();
  });

  it("nome e cidade: sem acento, maiusculos, so caracteres aceitos, nos limites do padrao", () => {
    expect(pixText("José & Filhos — Comércio!", 25)).toBe("JOSE FILHOS COMERCIO");
    expect(pixText("São José dos Campos do Norte", 15)).toBe("SAO JOSE DOS CA");
    expect(buildPixPayload({ ...input, beneficiary: "Empresa de Marketing Digital Muito Longa Ltda" })).toContain("5925EMPRESA DE MARKETING DIGI");
  });

  it("identificador e mascara da chave", () => {
    expect(pixTxid("6832f1aa-0000-4000-8000-000000000001")).toBe("NEXO6832F1AA0000");
    expect(maskPixKey("12345678901")).toBe("123***901");
    expect(maskPixKey("a@b.co")).toBe("***");
    expect(maskPixKey("12345678901")).not.toContain("45678");
  });
});

describe("chave PIX por tipo", () => {
  it.each([
    ["CPF_CNPJ", "123.456.789-09", "12345678909"],
    ["CPF_CNPJ", "12.345.678/0001-95", "12345678000195"],
    ["EMAIL", "  Contato@Nexo.COM.br ", "contato@nexo.com.br"],
    ["TELEFONE", "(82) 99999-1234", "+5582999991234"],
    ["TELEFONE", "+55 82 99999-1234", "+5582999991234"],
    ["ALEATORIA", "123E4567-E12B-12D1-A456-426655440000", "123e4567-e12b-12d1-a456-426655440000"],
  ] as const)("%s: %s", (type, raw, expected) => expect(normalizePixKey(type, raw)).toBe(expected));

  it.each([
    ["CPF_CNPJ", "123"],
    ["CPF_CNPJ", "abcdefghijk"],
    ["EMAIL", "sem-arroba"],
    ["EMAIL", "a@b"],
    ["TELEFONE", "123"],
    ["ALEATORIA", "nao-e-uuid"],
  ] as const)("recusa %s: %s", (type, raw) => expect(normalizePixKey(type, raw)).toBeNull());
});
