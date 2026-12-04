// Segundo fator de login (spec 0009). Valores usados pela autenticacao, pelas rotas e pelas telas.
export const MFA_ISSUER = "Nexo Digital";
export const MFA_CHALLENGE_SECONDS = 10 * 60;
export const MFA_TRUST_DEVICE_SECONDS = 30 * 24 * 3600;
export const MFA_BACKUP_CODES = 10;
/** Um codigo do aplicativo vale o passo atual e um vizinho de cada lado (30 s cada): guardado por mais que isso. */
export const MFA_USED_CODE_SECONDS = 120;
/** Rotas do app que conferem codigo com a pessoa ja dentro (ativar, desativar, novos codigos): erros por conta. */
export const MFA_APP_ATTEMPTS = { windowSeconds: 15 * 60, max: 10 };
