// Data civil (AAAA-MM-DD) de um instante num fuso IANA. Fuso invalido cai no padrao para nunca derrubar a tarefa diaria.
export function localDate(now: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Maceio", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  }
}
