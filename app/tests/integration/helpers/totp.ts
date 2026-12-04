import { createHmac } from "node:crypto";

// Codigo como o de um aplicativo autenticador (RFC 6238: SHA-1, 6 digitos, 30 s), a partir da chave em base32 que a tela
// mostra. Independe da biblioteca do app: se o app deixar de ser compativel com os aplicativos, o teste falha.

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32(text: string): Buffer {
  let bits = "";
  for (const char of text.replace(/=+$/, "").toUpperCase()) bits += ALPHABET.indexOf(char).toString(2).padStart(5, "0");
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
}

/** `step` desloca o periodo: -1 e o anterior, 1 o seguinte (o servidor aceita um de cada lado). */
export function totp(secretBase32: string, step = 0): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + step));
  const digest = createHmac("sha1", base32(secretBase32)).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** Um codigo de 6 digitos que com certeza nao vale agora. */
export function wrongTotp(secretBase32: string): string {
  const valid = new Set([-2, -1, 0, 1, 2].map((s) => totp(secretBase32, s)));
  let n = 0;
  while (valid.has(String(n).padStart(6, "0"))) n += 1;
  return String(n).padStart(6, "0");
}
