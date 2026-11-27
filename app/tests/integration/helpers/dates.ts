// Datas dos testes no fuso do cliente (America/Maceio, o padrao dos fixtures), nao em UTC: depois das 21h em Maceio o dia
// UTC ja e o seguinte e "hoje" em UTC viraria "futuro" para as regras do sistema.
export function civilDate(offsetDays = 0, now: Date = new Date()): string {
  const shifted = new Date(now.getTime() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Maceio", year: "numeric", month: "2-digit", day: "2-digit" }).format(shifted);
}
