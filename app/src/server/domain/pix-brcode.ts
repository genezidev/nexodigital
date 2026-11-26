// PIX "copia e cola" ESTATICO (BR Code, Manual de Padroes para Iniciacao do Pix, Banco Central). Montado aqui, sem API e
// sem rede: o sistema nunca toca no dinheiro e o PIX estatico nao avisa quando e pago (o admin confere e registra).
// O valor e SEMPRE o saldo calculado no servidor; o cliente nao escolhe valor.

export type PixKeyType = "CPF_CNPJ" | "EMAIL" | "TELEFONE" | "ALEATORIA";

/** CRC16/CCITT-FALSE (polinomio 0x1021, inicio 0xFFFF), em 4 hexadecimais maiusculos. Vetor: "123456789" -> 29B1. */
export function crc16(text: string): string {
  let crc = 0xffff;
  for (const byte of new TextEncoder().encode(text)) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

function field(id: string, value: string): string {
  return `${id}${String(value.length).padStart(2, "0")}${value}`;
}

/** Chave no formato aceito pelo banco: telefone com +55, CPF/CNPJ so digitos, e-mail em minusculas. Null se invalida. */
export function normalizePixKey(type: PixKeyType, raw: string): string | null {
  const text = raw.trim();
  if (type === "EMAIL") return /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,200}\.[A-Za-z]{2,}$/.test(text) && text.length <= 77 ? text.toLowerCase() : null;
  if (type === "CPF_CNPJ") {
    const digits = text.replace(/[.\-/\s]/g, "");
    return /^\d{11}$|^\d{14}$/.test(digits) ? digits : null;
  }
  if (type === "TELEFONE") {
    const digits = text.replace(/[()\s-]/g, "");
    const withPlus = digits.startsWith("+") ? digits : digits.startsWith("55") && digits.length >= 12 ? `+${digits}` : `+55${digits}`;
    return /^\+55\d{10,11}$/.test(withPlus) ? withPlus : null;
  }
  return /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(text) ? text.toLowerCase() : null;
}

export interface PixInput {
  key: string;
  beneficiary: string;
  city: string;
  amountCents: number;
  /** Identificador da cobranca: so letras e numeros, ate 25. */
  txid: string;
}

/** Remove acento, deixa maiusculo e mantem so o que o padrao aceita no nome e na cidade. */
export function pixText(value: string, max: number): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase()
    .slice(0, max);
}

export function buildPixPayload(input: PixInput): string {
  if (!Number.isInteger(input.amountCents) || input.amountCents < 1) throw new Error("Valor PIX invalido.");
  if (!/^[A-Za-z0-9]{1,25}$/.test(input.txid)) throw new Error("Identificador PIX invalido.");
  const beneficiary = pixText(input.beneficiary, 25);
  const city = pixText(input.city, 15);
  if (beneficiary === "" || city === "" || input.key === "") throw new Error("Dados PIX incompletos.");
  const amount = `${Math.floor(input.amountCents / 100)}.${String(input.amountCents % 100).padStart(2, "0")}`;
  const merchantAccount = field("00", "br.gov.bcb.pix") + field("01", input.key);
  const body =
    field("00", "01") + // versao do payload
    field("26", merchantAccount) +
    field("52", "0000") + // categoria
    field("53", "986") + // BRL
    field("54", amount) +
    field("58", "BR") +
    field("59", beneficiary) +
    field("60", city) +
    field("62", field("05", input.txid)) +
    "6304";
  return body + crc16(body);
}

/** Identificador estavel da cobranca (letras e numeros): "NEXO" + 12 primeiros hexadecimais do id. */
export function pixTxid(invoiceId: string): string {
  return `NEXO${invoiceId.replace(/-/g, "").slice(0, 12).toUpperCase()}`;
}

/** Mascara a chave para auditoria e telas de conferencia (nunca grava a chave inteira em log). */
export function maskPixKey(key: string): string {
  if (key.length <= 6) return "***";
  return `${key.slice(0, 3)}***${key.slice(-3)}`;
}
