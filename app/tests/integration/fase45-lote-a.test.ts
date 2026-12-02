import { beforeAll, describe, expect, it } from "vitest";
import { resolveTenantContext, type TenantContext } from "@/server/authorization/context";
import { ForbiddenError } from "@/server/errors";
import { assertAssignable, listAssignableUsers } from "@/server/services/contents";
import { createScript, editScript, getScriptDetail } from "@/server/services/scripts";
import { withTenant } from "@/server/db/scope";
import { makeStaffAssigned } from "./helpers/phase2";
import { appDb, makeWorld, ownerDb, type World } from "./helpers/world";

// Fase 4.5, lote A: quem pode ser "responsavel" (o administrador e o STAFF atribuido ao cliente) e a lista bate com a regra do servidor.

let w: World;
let admin: TenantContext;
let owner: TenantContext;
let staffAssigned: { id: string };
let staffOther: { id: string };

const ctxOf = (userId: string, clientId: string) => resolveTenantContext(appDb, { userId, activeClientId: clientId });

beforeAll(async () => {
  w = await makeWorld();
  staffAssigned = await makeStaffAssigned(w.clientA, "staff-resp-a");
  staffOther = await makeStaffAssigned(w.clientB, "staff-resp-b");
  admin = await ctxOf(w.admin.id, w.clientA);
  owner = await ctxOf(w.ownerA.id, w.clientA);
});

describe("responsavel de peca e roteiro", () => {
  it("a lista traz o administrador (agencia de uma pessoa so) e o STAFF atribuido a este cliente, e so eles", async () => {
    const list = await listAssignableUsers(appDb, admin);
    const ids = list.map((u) => u.id);
    expect(ids).toContain(w.admin.id);
    expect(ids).toContain(staffAssigned.id);
    expect(ids).not.toContain(staffOther.id); // STAFF atribuido so a outro cliente
    expect(ids).not.toContain(w.ownerA.id); // gente do cliente nunca
    expect(list.find((u) => u.id === w.admin.id)?.kind).toBe("ADMIN");
  });

  it("todo nome da lista e aceito pela regra do servidor, e quem nao esta nela e recusado", async () => {
    for (const u of await listAssignableUsers(appDb, admin)) {
      await expect(withTenant(appDb, admin, (s) => assertAssignable(s, u.id))).resolves.toBeUndefined();
    }
    await expect(withTenant(appDb, admin, (s) => assertAssignable(s, staffOther.id))).rejects.toMatchObject({ code: "INVALID_ASSIGNEE" });
    await expect(withTenant(appDb, admin, (s) => assertAssignable(s, w.ownerA.id))).rejects.toMatchObject({ code: "INVALID_ASSIGNEE" });
  });

  it("o cliente nao recebe a lista da equipe", async () => {
    await expect(listAssignableUsers(appDb, owner)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("roteiro simples: titulo e link do documento", () => {
  it("cria so com titulo e link https; o link e normalizado; http e recusado; editar troca e limpa o link; roteiro antigo segue sem link", async () => {
    const ok = await createScript(appDb, admin, { title: "Roteiro do Drive", documentUrl: "https://drive.google.com/file/d/abc/view" });
    const detail = await getScriptDetail(appDb, admin, ok.id);
    expect(detail.script).toMatchObject({ title: "Roteiro do Drive", documentUrl: "https://drive.google.com/file/d/abc/view" });
    await expect(createScript(appDb, admin, { title: "x", documentUrl: "http://inseguro.example/r" })).rejects.toMatchObject({ code: "INVALID_LINK" });
    await expect(createScript(appDb, admin, { title: "x", documentUrl: "javascript:alert(1)" })).rejects.toMatchObject({ code: "INVALID_LINK" });
    await editScript(appDb, admin, ok.id, { documentUrl: "https://exemplo.com.br/novo" });
    expect((await getScriptDetail(appDb, admin, ok.id)).script.documentUrl).toBe("https://exemplo.com.br/novo");
    await editScript(appDb, admin, ok.id, { documentUrl: "" });
    expect((await getScriptDetail(appDb, admin, ok.id)).script.documentUrl).toBeNull();
    const old = await createScript(appDb, admin, { title: "Roteiro antigo", objective: "Objetivo antigo" });
    expect((await getScriptDetail(appDb, admin, old.id)).script).toMatchObject({ documentUrl: null, objective: "Objetivo antigo" });
  });

  it("o banco recusa link que nao e https (SQL direto) e o cliente nao escreve roteiro", async () => {
    await expect(ownerDb.$executeRawUnsafe(`INSERT INTO scripts (client_id, title, document_url) VALUES ('${w.clientA}', 't', 'http://x.example')`)).rejects.toThrow();
    await expect(ownerDb.$executeRawUnsafe(`INSERT INTO scripts (client_id, title, document_url) VALUES ('${w.clientA}', 't', 'https://x.example/com espaco')`)).rejects.toThrow();
    await expect(createScript(appDb, owner, { title: "x", documentUrl: "https://exemplo.com.br" })).rejects.toBeInstanceOf(ForbiddenError);
  });
});
