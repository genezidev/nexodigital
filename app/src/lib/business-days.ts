// Prazo de aprovacao em dias uteis (spec 0012): sabado e domingo nao contam; feriados nao sao considerados.

export const APPROVAL_DEADLINE_BUSINESS_DAYS = 3;

/** Dias de segunda a sexta ENTRE as duas datas (sem contar nenhuma das duas). Datas "AAAA-MM-DD". */
export function businessDaysBetween(fromIso: string, toIso: string): number {
  const end = Date.parse(`${toIso}T00:00:00Z`);
  let count = 0;
  for (let t = Date.parse(`${fromIso}T00:00:00Z`) + 86_400_000; t < end; t += 86_400_000) {
    const day = new Date(t).getUTCDay();
    if (day !== 0 && day !== 6) count++;
  }
  return count;
}

/** Passaram os 3 dias uteis inteiros: enviada na sexta, vale a partir de quinta. */
export const approvalDeadlinePassed = (sentIso: string, todayIso: string) => businessDaysBetween(sentIso, todayIso) >= APPROVAL_DEADLINE_BUSINESS_DAYS;
