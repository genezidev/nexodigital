// Valor por extenso em reais (pt-BR) para o recibo. Aceita ate 999.999.999,99; fora disso devolve null (nao inventa).

const UNITS = ["", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze", "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"];
const TENS = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
const HUNDREDS = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos", "setecentos", "oitocentos", "novecentos"];

function below1000(n: number): string {
  if (n === 0) return "";
  if (n === 100) return "cem";
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rest = n % 100;
  if (h > 0) parts.push(HUNDREDS[h]);
  if (rest > 0) {
    if (rest < 20) parts.push(UNITS[rest]);
    else {
      const t = Math.floor(rest / 10);
      const u = rest % 10;
      parts.push(u === 0 ? TENS[t] : `${TENS[t]} e ${UNITS[u]}`);
    }
  }
  return parts.join(" e ");
}

function integerInWords(n: number): string {
  if (n === 0) return "zero";
  const millions = Math.floor(n / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1000);
  const rest = n % 1000;
  const parts: string[] = [];
  if (millions > 0) parts.push(`${below1000(millions)} ${millions === 1 ? "milhão" : "milhões"}`);
  if (thousands > 0) parts.push(thousands === 1 ? "mil" : `${below1000(thousands)} mil`);
  if (rest > 0) parts.push(below1000(rest));
  // "e" antes do ultimo bloco quando o valor dele e menor que 100 ou centena exata ("mil e quinhentos", "um milhao e quinhentos mil")
  const lastValue = rest > 0 ? rest : thousands > 0 ? thousands : millions;
  if (parts.length > 1 && (lastValue < 100 || lastValue % 100 === 0)) {
    const last = parts.pop()!;
    return `${parts.join(" ")} e ${last}`;
  }
  return parts.join(" ");
}

export function centsInWords(cents: number): string | null {
  if (!Number.isInteger(cents) || cents < 0 || cents > 99_999_999_999) return null;
  const reais = Math.floor(cents / 100);
  const centavos = cents % 100;
  // "um milhao de reais", "dois milhoes de reais": milhao redondo pede "de".
  const unit = reais === 1 ? "real" : reais > 0 && reais % 1_000_000 === 0 ? "de reais" : "reais";
  const reaisText = `${integerInWords(reais)} ${unit}`;
  if (centavos === 0) return reaisText;
  const centavosText = `${integerInWords(centavos)} ${centavos === 1 ? "centavo" : "centavos"}`;
  return reais === 0 ? centavosText : `${reaisText} e ${centavosText}`;
}
