import type { TenantContext } from "@/server/authorization/context";
import { ForbiddenError } from "@/server/errors";

export type Action =
  // Fase 1
  | "client:read"
  | "client:update"
  | "member:read"
  | "member:manage"
  | "invitation:read"
  | "invitation:create"
  | "invitation:revoke"
  | "audit:read"
  // Fase 2: plano, assinatura e ciclo (so ADMIN escreve; STAFF le; o cliente le o proprio retrato)
  | "plan:read"
  | "plan:manage"
  | "subscription:read"
  | "subscription:manage"
  | "cycle:read"
  | "cycle:manage"
  // Spec 0012: so ADMIN (nenhum papel da tabela recebe).
  | "content:approve_overdue"
  // Spec 0012: banco de ideias (marcar como usada e so da agencia).
  | "idea:read"
  | "idea:write"
  | "idea:use"
  // Fase 2: conteudos, versoes, aprovacao e comentarios
  | "content:read"
  | "content:write"
  | "content:classify"
  | "content:approve"
  | "comment:read"
  | "comment:create"
  | "comment:create_internal"
  // Fase 2: roteiros, gravacoes e arquivos
  | "script:read"
  | "script:write"
  | "recording:submit"
  | "recording:review"
  | "asset:read"
  | "asset:upload"
  | "asset:attach"
  | "asset:delete_any"
  // D-0025: links de midia externos (mesmas pessoas que anexam arquivo; o cliente so em gravacao dele, o banco confere)
  | "media_link:read"
  | "media_link:create"
  | "media_link:remove"
  // D-0026: o dono do cliente gerencia a equipe (colaboradores) do proprio cliente
  | "team:manage"
  // D-0027/D-0029: dado financeiro (valor do plano, cobrancas, pagamentos, contratos). ADMIN e dono do cliente; STAFF so com a
  // concessao explicita "finance:read" em client_members.permissions; colaborador nunca.
  | "finance:read"
  // D-0029: so o ADMIN emite, cancela, registra pagamento, estorna, cuida dos contratos e dos dados de PIX e recibo.
  | "finance:manage"
  | "contract:read"
  | "contract:manage"
  // D-0029: relatorios. A agencia escreve rascunho (ADMIN e STAFF atribuido); so o ADMIN publica; o cliente le o publicado.
  | "report:read"
  | "report:write"
  | "report:publish"
  // Fase 4 (D-0030): indicadores. A agencia escreve rascunho (ADMIN e STAFF atribuido); so o ADMIN confirma importacao e publica;
  // o cliente le so o publicado.
  | "metric:read"
  | "metric:write"
  | "metric:import"
  | "metric:publish"
  // Fase 4 (D-0030): central de links. Mesmas regras dos indicadores: a agencia escreve rascunho; so o ADMIN publica; o cliente le o publicado.
  | "link:read"
  | "link:write"
  | "link:publish"
  // Fase 4 (D-0030): melhorias. A agencia registra (ADMIN e STAFF atribuido); so o ADMIN compartilha; o cliente le a compartilhada e concluida.
  | "improvement:read"
  | "improvement:write"
  | "improvement:share"
  // Fase 4 (D-0030): reunioes. A agencia agenda e registra (ADMIN e STAFF atribuido); so o ADMIN compartilha; o cliente le a compartilhada.
  | "meeting:read"
  | "meeting:write"
  | "meeting:share"
  // Spec 0006: lembretes agendados sao da agencia; o cliente so recebe o aviso.
  | "reminder:read"
  | "reminder:write";

const CLIENT_SIDE_COMMON: readonly Action[] = [
  "idea:read",
  "idea:write",
  "client:read",
  "subscription:read",
  "cycle:read",
  "content:read",
  "comment:read",
  "comment:create",
  "script:read",
  "recording:submit",
  "asset:read",
  "asset:upload",
  "media_link:read",
  "media_link:create",
  "media_link:remove",
  "report:read",
  "metric:read",
  "link:read",
  "improvement:read",
  "meeting:read",
];

const BY_MEMBER_ROLE: Record<string, readonly Action[]> = {
  // STAFF atribuido: opera conteudos, roteiros e arquivos; NAO mexe em plano, assinatura, ciclo nem
  // classificacao de cota, e NAO aprova em nome do cliente. content:write e script:write sao padrao
  // e podem ser revogados por entrada "-content:write" em client_members.permissions.
  STAFF: [
    "idea:read",
    "idea:write",
    "idea:use",
    "client:read",
    "member:read",
    "invitation:read",
    "audit:read",
    "plan:read",
    "subscription:read",
    "cycle:read",
    "content:read",
    "content:write",
    "comment:read",
    "comment:create",
    "comment:create_internal",
    "script:read",
    "script:write",
    "recording:submit",
    "recording:review",
    "asset:read",
    "asset:upload",
    "asset:attach",
    "media_link:read",
    "media_link:create",
    "media_link:remove",
    "report:read",
    "report:write",
    "metric:read",
    "metric:write",
    "link:read",
    "link:write",
    "improvement:read",
    "improvement:write",
    "meeting:read",
    "meeting:write",
    "reminder:read",
    "reminder:write",
  ],
  CLIENT_OWNER: [...CLIENT_SIDE_COMMON, "member:read", "content:approve", "team:manage", "finance:read", "contract:read"],
  // So aprova com a concessao explicita "content:approve" em client_members.permissions.
  CLIENT_COLLABORATOR: [...CLIENT_SIDE_COMMON],
};

/** Concessoes que o ADMIN pode dar a um CLIENT_COLLABORATOR (nenhuma outra e aceita). */
const GRANTABLE_TO_COLLABORATOR: readonly Action[] = ["content:approve"];

/** Concessoes que o ADMIN pode dar a um STAFF (por pessoa e cliente): ler cobrancas, pagamentos e contratos. Nada de escrita. */
const GRANTABLE_TO_STAFF: readonly Action[] = ["finance:read", "contract:read"];
/** `contract:read` do STAFF vem junto com a concessao `finance:read` (uma so chave na tela). */
const STAFF_GRANT_KEY: Record<string, string> = { "finance:read": "finance:read", "contract:read": "finance:read" };

/** Acoes que NINGUEM da agencia executa: a decisao do cliente nunca e tomada em nome dele. */
const NEVER_BY_AGENCY: readonly Action[] = ["content:approve"];

/** Deny-by-default. ADMIN pode tudo no cliente ativo (menos o que e so do cliente); os demais, so o que a tabela lista. */
export function can(ctx: TenantContext, action: Action): boolean {
  if (ctx.globalRole === "ADMIN") return !NEVER_BY_AGENCY.includes(action);
  if (!ctx.memberRole) return false;
  if (ctx.memberRole === "STAFF" && ctx.permissions.includes(`-${action}`)) return false;
  if (BY_MEMBER_ROLE[ctx.memberRole]?.includes(action)) return true;
  if (ctx.memberRole === "STAFF" && GRANTABLE_TO_STAFF.includes(action)) return ctx.permissions.includes(STAFF_GRANT_KEY[action]);
  if (ctx.memberRole === "CLIENT_COLLABORATOR" && GRANTABLE_TO_COLLABORATOR.includes(action)) {
    return ctx.permissions.includes(action);
  }
  return false;
}

export function assertCan(ctx: TenantContext, action: Action): void {
  if (!can(ctx, action)) throw new ForbiddenError();
}

/** Lado da agencia (ADMIN ou STAFF atribuido). O cliente nunca e "agencia", qualquer que seja o papel. */
export function isAgency(ctx: Pick<TenantContext, "globalRole">): boolean {
  return ctx.globalRole === "ADMIN" || ctx.globalRole === "STAFF";
}
