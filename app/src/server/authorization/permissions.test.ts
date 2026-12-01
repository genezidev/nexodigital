import { describe, expect, it } from "vitest";
import type { TenantContext } from "@/server/authorization/context";
import { can, type Action } from "@/server/authorization/permissions";

const ctx = (globalRole: "ADMIN" | "STAFF" | "USER", memberRole: TenantContext["memberRole"], permissions: string[] = []) =>
  ({ clientId: "c", userId: "u", globalRole, memberRole, permissions }) as unknown as TenantContext;

const ADMIN = ctx("ADMIN", null);
const STAFF = ctx("STAFF", "STAFF");
const OWNER = ctx("USER", "CLIENT_OWNER");
const COLLAB = ctx("USER", "CLIENT_COLLABORATOR");
const COLLAB_APPROVER = ctx("USER", "CLIENT_COLLABORATOR", ["content:approve"]);

// Matriz da spec 0002 (papeis e permissoes).
describe("matriz de permissoes da fase 2", () => {
  const rows: [Action, boolean, boolean, boolean, boolean][] = [
    // acao, ADMIN, STAFF, OWNER, COLLAB
    ["plan:read", true, true, false, false],
    ["plan:manage", true, false, false, false],
    ["subscription:manage", true, false, false, false],
    ["subscription:read", true, true, true, true],
    ["cycle:manage", true, false, false, false],
    ["cycle:read", true, true, true, true],
    ["content:classify", true, false, false, false],
    ["content:write", true, true, false, false],
    ["content:read", true, true, true, true],
    ["content:approve", false, false, true, false],
    ["comment:create", true, true, true, true],
    ["comment:create_internal", true, true, false, false],
    ["script:write", true, true, false, false],
    ["script:read", true, true, true, true],
    ["recording:submit", true, true, true, true],
    ["recording:review", true, true, false, false],
    ["asset:upload", true, true, true, true],
    ["asset:attach", true, true, false, false],
    ["asset:delete_any", true, false, false, false],
    // D-0025: links de midia (cliente le, cadastra e remove; o banco limita o cliente a gravacao dele e ao que ele cadastrou)
    ["media_link:read", true, true, true, true],
    ["media_link:create", true, true, true, true],
    ["media_link:remove", true, true, true, true],
    // D-0026: so o dono (e o admin) gerenciam a equipe; colaborador e STAFF nao
    ["team:manage", true, false, true, false],
    // D-0027/D-0029: financeiro so para ADMIN e dono; STAFF so com concessao (testada abaixo); colaborador nunca
    ["finance:read", true, false, true, false],
    ["contract:read", true, false, true, false],
    ["finance:manage", true, false, false, false],
    ["contract:manage", true, false, false, false],
    // D-0029: relatorios (agencia escreve rascunho, so o ADMIN publica, o cliente le)
    ["report:read", true, true, true, true],
    ["report:write", true, true, false, false],
    ["report:publish", true, false, false, false],
    // Fase 4: indicadores (agencia escreve rascunho; so o ADMIN importa e publica; o cliente le o publicado)
    ["metric:read", true, true, true, true],
    ["metric:write", true, true, false, false],
    ["metric:import", true, false, false, false],
    ["metric:publish", true, false, false, false],
    ["link:read", true, true, true, true],
    ["link:write", true, true, false, false],
    ["link:publish", true, false, false, false],
    ["improvement:read", true, true, true, true],
    ["improvement:write", true, true, false, false],
    ["improvement:share", true, false, false, false],
    ["meeting:read", true, true, true, true],
    ["meeting:write", true, true, false, false],
    ["meeting:share", true, false, false, false],
  ];
  it.each(rows)("%s", (action, admin, staff, owner, collab) => {
    expect(can(ADMIN, action), "ADMIN").toBe(admin);
    expect(can(STAFF, action), "STAFF").toBe(staff);
    expect(can(OWNER, action), "OWNER").toBe(owner);
    expect(can(COLLAB, action), "COLLAB").toBe(collab);
  });

  it("colaborador so aprova com a concessao explicita; nenhuma outra concessao vale", () => {
    expect(can(COLLAB_APPROVER, "content:approve")).toBe(true);
    expect(can(ctx("USER", "CLIENT_COLLABORATOR", ["content:write", "plan:manage", "content:classify"]), "content:write")).toBe(false);
    expect(can(ctx("USER", "CLIENT_COLLABORATOR", ["plan:manage"]), "plan:manage")).toBe(false);
    expect(can(ctx("USER", "CLIENT_OWNER", ["content:write"]), "content:write")).toBe(false);
  });

  it("finance:read nao e concedivel a colaborador por entrada em permissions", () => {
    expect(can(ctx("USER", "CLIENT_COLLABORATOR", ["finance:read"]), "finance:read")).toBe(false);
  });

  it("STAFF le financeiro e contrato SO com a concessao finance:read; a concessao nunca da escrita nem publicacao", () => {
    const comGrant = ctx("STAFF", "STAFF", ["finance:read"]);
    expect(can(ctx("STAFF", "STAFF"), "finance:read")).toBe(false);
    expect(can(comGrant, "finance:read")).toBe(true);
    expect(can(comGrant, "contract:read")).toBe(true);
    for (const a of ["finance:manage", "contract:manage", "report:publish"] as const) expect(can(comGrant, a), a).toBe(false);
    // outra concessao (ou so uma revogacao) nao abre o financeiro
    expect(can(ctx("STAFF", "STAFF", ["content:approve", "-content:write"]), "finance:read")).toBe(false);
  });

  it("concessao finance:read nao vale para colaborador nem para dono de outro papel; contrato:manage e finance:manage so do ADMIN", () => {
    expect(can(ctx("USER", "CLIENT_COLLABORATOR", ["finance:read", "contract:read", "finance:manage"]), "contract:read")).toBe(false);
    expect(can(ctx("USER", "CLIENT_OWNER", ["finance:manage"]), "finance:manage")).toBe(false);
    expect(can(ctx("STAFF", "STAFF", ["finance:manage", "contract:manage"]), "contract:manage")).toBe(false);
  });

  it("team:manage nao e concedivel: nem a colaborador nem por entrada em permissions", () => {
    expect(can(ctx("USER", "CLIENT_COLLABORATOR", ["team:manage"]), "team:manage")).toBe(false);
    expect(can(ctx("STAFF", "STAFF", ["team:manage"]), "team:manage")).toBe(false);
  });

  it("STAFF pode ter content:write e script:write revogados por entrada negativa", () => {
    const s = ctx("STAFF", "STAFF", ["-content:write"]);
    expect(can(s, "content:write")).toBe(false);
    expect(can(s, "script:write")).toBe(true);
  });

  it("ADMIN e STAFF nunca aprovam em nome do cliente; sem papel de membro nao ha nada (nega por padrao)", () => {
    expect(can(ctx("STAFF", "STAFF", ["content:approve"]), "content:approve")).toBe(false);
    expect(can(ctx("USER", null), "content:read")).toBe(false);
  });
});
