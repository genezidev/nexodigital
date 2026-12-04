import { z } from "zod";

// Spec 0009: corpos das rotas do segundo fator.
const password = z.string().min(1, "Informe a sua senha.").max(128, "Senha longa demais.");
const code = z.string().trim().min(6, "Informe o código.").max(32, "Código longo demais.");

export const mfaPasswordBody = z.object({ password });
export const mfaCodeBody = z.object({ code });
export const mfaPasswordCodeBody = z.object({ password, code });
