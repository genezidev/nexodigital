// O envio de e-mail so existe quando RESEND_API_KEY e EMAIL_FROM estao definidos (os dois; a validade e o
// "juntos ou nenhum" sao conferidos na partida por env.ts). Leitura leve de proposito: as paginas chamam isto
// em tempo de requisicao e o build nao pode exigir as demais variaveis de producao.
// Sem eles, recuperacao de senha e convite por e-mail aparecem como "indisponiveis" na interface e o servidor
// recusa o fluxo (nunca sucesso falso, nunca vazar se o e-mail existe).
export function isEmailDeliveryAvailable(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
}
