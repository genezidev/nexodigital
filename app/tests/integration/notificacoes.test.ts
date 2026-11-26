import { beforeAll, describe, expect, it } from "vitest";
import { resolveTenantContext, type TenantContext } from "@/server/authorization/context";
import { withOwnRows, withTenant } from "@/server/db/scope";
import { recipientIds } from "@/server/repositories/notifications";
import { addComment, decideApproval, sendVersion } from "@/server/services/contents";
import { loadMyNotifications, markAllNotificationsRead, markNotificationRead, notify } from "@/server/services/notifications";
import { submitRecording, transitionScript } from "@/server/services/scripts";
import { appDb, makeUser, makeWorld, ownerDb, type World } from "./helpers/world";
import { makeAwaitingContent, makeCollaboratorWithApproval, makePhase2, makeStaffAssigned, sys, type Phase2Data } from "./helpers/phase2";

// Sino de notificacoes (spec 0003, lote 2) contra o banco real: quem e avisado em cada evento, quem NAO e,
// isolamento por pessoa e por cliente (RLS, colunas, gatilho) e aviso que falha sem derrubar a acao.

let w: World;
let a: Phase2Data;
let staffA: { id: string; email: string };
let staffFree: { id: string; email: string };
let approver: { id: string; email: string };
let adminCtx: TenantContext;
let ownerCtx: TenantContext;
let collabCtx: TenantContext;
let approverCtx: TenantContext;

const ids = async (userId: string) => (await loadMyNotifications(appDb, userId, 50)).items;
const typesOf = async (userId: string) => (await ids(userId)).map((n) => n.type);

beforeAll(async () => {
  w = await makeWorld();
  a = await makePhase2(w.clientA, w.admin.id, w.ownerA.id);
  staffA = await makeStaffAssigned(w.clientA, "staff-aviso");
  staffFree = await makeUser("STAFF", "staff-livre");
  approver = await makeCollaboratorWithApproval(w.clientA);
  const ctx = (userId: string) => resolveTenantContext(appDb, { userId, activeClientId: w.clientA });
  adminCtx = await ctx(w.admin.id);
  ownerCtx = await ctx(w.ownerA.id);
  collabCtx = await ctx(w.collabA.id);
  approverCtx = await ctx(approver.id);
});

describe("quem e avisado (funcao do banco)", () => {
  it("AGENCY: todo ADMIN e o STAFF atribuido; nunca staff nao atribuido nem gente do cliente", async () => {
    const got = await withTenant(appDb, ownerCtx, (s) => recipientIds(s.tx, w.clientA, "AGENCY"));
    expect(got).toContain(w.admin.id);
    expect(got).toContain(staffA.id);
    expect(got).not.toContain(staffFree.id);
    expect(got).not.toContain(w.ownerA.id);
    expect(got).not.toContain(w.collabA.id);
  });

  it("CLIENT_APPROVERS: dono e colaborador COM content:approve; o colaborador comum fica de fora; CLIENT_ALL inclui os dois", async () => {
    const appr = await withTenant(appDb, adminCtx, (s) => recipientIds(s.tx, w.clientA, "CLIENT_APPROVERS"));
    expect(appr).toEqual(expect.arrayContaining([w.ownerA.id, approver.id]));
    expect(appr).not.toContain(w.collabA.id);
    expect(appr).not.toContain(w.admin.id);
    const all = await withTenant(appDb, adminCtx, (s) => recipientIds(s.tx, w.clientA, "CLIENT_ALL"));
    expect(all).toEqual(expect.arrayContaining([w.ownerA.id, approver.id, w.collabA.id]));
    expect(all).not.toContain(staffA.id);
  });

  it("conta bloqueada nao e avisada", async () => {
    const blocked = await makeStaffAssigned(w.clientA, "staff-bloqueado");
    await ownerDb.user.update({ where: { id: blocked.id }, data: { banned: true } });
    const got = await withTenant(appDb, adminCtx, (s) => recipientIds(s.tx, w.clientA, "AGENCY"));
    expect(got).not.toContain(blocked.id);
  });

  it("o cliente A nao consegue pedir destinatarios do cliente B (so o cliente da sessao)", async () => {
    await expect(withTenant(appDb, ownerCtx, (s) => recipientIds(s.tx, w.clientB, "CLIENT_ALL"))).rejects.toThrow();
  });
});

describe("eventos da fase 2 avisam as pessoas certas", () => {
  it("peca compartilhada enviada para aprovacao: avisa dono e colaborador aprovador; nao avisa o colaborador comum, a equipe nem quem enviou", async () => {
    const t = await sys(async (tx) => {
      const content = await tx.content.create({ data: { clientId: w.clientA, cycleId: a.cycleId, title: "PECA-AVISO-ENVIO", format: "ARTE", plannedOn: new Date("2026-11-15T00:00:00Z"), visibility: "COMPARTILHADO", status: "EM_PRODUCAO" } });
      await tx.contentVersion.create({ data: { clientId: w.clientA, contentId: content.id, number: 1, status: "RASCUNHO", caption: "legenda", authorId: w.admin.id } });
      return content.id;
    });
    await sendVersion(appDb, adminCtx, t);
    const own = (await ids(w.ownerA.id)).filter((n) => n.detail === "PECA-AVISO-ENVIO");
    expect(own.map((n) => n.type)).toEqual(["CONTENT_SENT_FOR_APPROVAL"]);
    expect(own[0].href).toBe(`/portal/contents/${t}`);
    expect((await ids(approver.id)).some((n) => n.detail === "PECA-AVISO-ENVIO")).toBe(true);
    expect((await ids(w.collabA.id)).some((n) => n.detail === "PECA-AVISO-ENVIO")).toBe(false);
    expect((await ids(staffA.id)).some((n) => n.detail === "PECA-AVISO-ENVIO")).toBe(false);
    expect((await ids(w.admin.id)).some((n) => n.detail === "PECA-AVISO-ENVIO")).toBe(false);
  });

  it("peca INTERNA enviada: o cliente nao e avisado de algo que ele nem enxerga", async () => {
    const t = await sys(async (tx) => {
      const content = await tx.content.create({ data: { clientId: w.clientA, cycleId: a.cycleId, title: "PECA-INTERNA-SEM-AVISO", format: "ARTE", plannedOn: new Date("2026-11-16T00:00:00Z"), visibility: "INTERNO", status: "EM_PRODUCAO" } });
      await tx.contentVersion.create({ data: { clientId: w.clientA, contentId: content.id, number: 1, status: "RASCUNHO", caption: "legenda", authorId: w.admin.id } });
      return content.id;
    });
    await sendVersion(appDb, adminCtx, t);
    for (const u of [w.ownerA.id, approver.id, w.collabA.id]) expect((await ids(u)).some((n) => n.detail === "PECA-INTERNA-SEM-AVISO")).toBe(false);
  });

  it("decisao do cliente: avisa admin e staff atribuido (nao o staff livre, nem o dono que decidiu); texto muda com a decisao", async () => {
    const x = await makeAwaitingContent(w.clientA, a.cycleId, w.admin.id);
    await decideApproval(appDb, ownerCtx, { contentId: x.contentId, versionId: x.versionId, decision: "APROVADO" });
    const adminGot = (await ids(w.admin.id)).filter((n) => n.href.includes(x.contentId));
    expect(adminGot.map((n) => n.type)).toEqual(["CONTENT_APPROVED"]);
    expect(adminGot[0].href).toBe(`/admin/contents/${x.contentId}?client=${w.clientA}`);
    expect((await ids(staffA.id)).some((n) => n.href.includes(x.contentId))).toBe(true);
    expect((await ids(staffFree.id)).some((n) => n.href.includes(x.contentId))).toBe(false);
    expect((await ids(w.ownerA.id)).some((n) => n.href.includes(x.contentId) && n.type === "CONTENT_APPROVED")).toBe(false);

    const y = await makeAwaitingContent(w.clientA, a.cycleId, w.admin.id);
    await decideApproval(appDb, approverCtx, { contentId: y.contentId, versionId: y.versionId, decision: "REVISAO_SOLICITADA", comment: "Troque a imagem, por favor." });
    expect((await typesOf(w.admin.id))).toContain("CONTENT_CHANGES_REQUESTED");
  });

  it("decisao repetida (replay) nao gera aviso novo", async () => {
    const x = await makeAwaitingContent(w.clientA, a.cycleId, w.admin.id);
    await decideApproval(appDb, ownerCtx, { contentId: x.contentId, versionId: x.versionId, decision: "APROVADO" });
    const before = (await ids(w.admin.id)).filter((n) => n.href.includes(x.contentId)).length;
    await decideApproval(appDb, ownerCtx, { contentId: x.contentId, versionId: x.versionId, decision: "APROVADO" });
    expect((await ids(w.admin.id)).filter((n) => n.href.includes(x.contentId)).length).toBe(before);
  });

  it("comentario: compartilhado do cliente avisa a agencia; compartilhado da agencia avisa o cliente; INTERNO nunca avisa o cliente", async () => {
    const x = await makeAwaitingContent(w.clientA, a.cycleId, w.admin.id);
    await addComment(appDb, collabCtx, { contentId: x.contentId, body: "Tudo certo por aqui?", visibility: "COMPARTILHADO" });
    expect((await ids(w.admin.id)).some((n) => n.type === "COMMENT_ADDED" && n.href.includes(x.contentId))).toBe(true);
    expect((await ids(w.collabA.id)).some((n) => n.href.includes(x.contentId))).toBe(false); // quem comentou nao se avisa

    await addComment(appDb, adminCtx, { contentId: x.contentId, body: "Respondendo ao cliente.", visibility: "COMPARTILHADO" });
    for (const u of [w.ownerA.id, w.collabA.id, approver.id]) {
      expect((await ids(u)).some((n) => n.type === "COMMENT_ADDED" && n.href === `/portal/contents/${x.contentId}`), u).toBe(true);
    }

    const z = await makeAwaitingContent(w.clientA, a.cycleId, w.admin.id);
    await addComment(appDb, adminCtx, { contentId: z.contentId, body: "NOTA INTERNA DA AGENCIA", visibility: "INTERNO" });
    for (const u of [w.ownerA.id, w.collabA.id, approver.id]) expect((await ids(u)).some((n) => n.href.includes(z.contentId)), u).toBe(false);
  });

  it("roteiro enviado ao cliente avisa o cliente; gravacao enviada avisa a agencia; pedido de regravacao avisa o cliente", async () => {
    const script = await sys(async (tx) => tx.script.create({ data: { clientId: w.clientA, title: "ROTEIRO-AVISO", status: "RASCUNHO" } }));
    await transitionScript(appDb, adminCtx, script.id, "ENVIADO");
    for (const u of [w.ownerA.id, w.collabA.id]) expect((await ids(u)).some((n) => n.type === "SCRIPT_SENT" && n.detail === "ROTEIRO-AVISO"), u).toBe(true);
    expect((await ids(staffA.id)).some((n) => n.detail === "ROTEIRO-AVISO")).toBe(false);

    await transitionScript(appDb, adminCtx, script.id, "AGUARDANDO_GRAVACAO");
    await submitRecording(appDb, ownerCtx, { scriptId: script.id, url: "https://www.youtube.com/watch?v=abc123" });
    expect((await ids(w.admin.id)).some((n) => n.type === "RECORDING_SUBMITTED" && n.detail === "ROTEIRO-AVISO")).toBe(true);
    expect((await ids(staffA.id)).some((n) => n.type === "RECORDING_SUBMITTED")).toBe(true);
    expect((await ids(w.ownerA.id)).some((n) => n.type === "RECORDING_SUBMITTED")).toBe(false);
  });

  it("a pessoa que fez a acao nunca e avisada dela, mesmo estando no publico (excludeUserId)", async () => {
    await withTenant(appDb, adminCtx, (s) =>
      notify(s.tx, { clientId: w.clientA, audience: "AGENCY", type: "COMMENT_ADDED", excludeUserId: w.admin.id, target: { kind: "client" }, detail: "SEM-AUTO-AVISO" }),
    );
    expect((await ids(w.admin.id)).some((n) => n.detail === "SEM-AUTO-AVISO")).toBe(false);
    expect((await ids(staffA.id)).some((n) => n.detail === "SEM-AUTO-AVISO")).toBe(true);
  });

  it("aviso que falha NAO derruba a acao: a transacao segue e o resto e gravado", async () => {
    const marker = `marca-${Date.now()}`;
    await withTenant(appDb, adminCtx, async (s) => {
      await notify(s.tx, { clientId: w.clientA, audience: "BOGUS" as never, type: "COMMENT_ADDED", target: { kind: "client" } });
      await s.tx.auditLog.create({ data: { clientId: w.clientA, actorId: w.admin.id, action: "teste.depois_do_aviso", entityType: "teste", entityId: marker } });
    });
    expect(await ownerDb.auditLog.count({ where: { entityId: marker } })).toBe(1);
  });
});

describe("isolamento do sino", () => {
  it("cada pessoa le e marca como lido so o que e dela; aviso alheio responde como 'nada a fazer'", async () => {
    const mine = (await ids(w.admin.id))[0];
    expect(mine).toBeDefined();
    expect(await markNotificationRead(appDb, w.ownerA.id, mine.id)).toBe(0); // nao e do dono: nada muda
    expect((await ids(w.admin.id)).find((n) => n.id === mine.id)?.readAt).toBeNull();
    expect(await markNotificationRead(appDb, w.admin.id, mine.id)).toBe(1);
    expect(await markNotificationRead(appDb, w.admin.id, mine.id)).toBe(0); // ja lido
    const before = (await loadMyNotifications(appDb, w.ownerA.id)).unread;
    await markAllNotificationsRead(appDb, w.admin.id);
    expect((await loadMyNotifications(appDb, w.admin.id)).unread).toBe(0);
    expect((await loadMyNotifications(appDb, w.ownerA.id)).unread).toBe(before); // marcar todas so afeta quem pediu
  });

  it("cliente A nunca ve aviso do cliente B", async () => {
    const x = await makeAwaitingContent(w.clientB, (await makePhase2(w.clientB, w.admin.id, w.ownerB.id)).cycleId, w.admin.id);
    const ownerB = await resolveTenantContext(appDb, { userId: w.ownerB.id, activeClientId: w.clientB });
    await decideApproval(appDb, ownerB, { contentId: x.contentId, versionId: x.versionId, decision: "APROVADO" });
    for (const u of [w.ownerA.id, w.collabA.id, approver.id, staffA.id]) expect((await ids(u)).some((n) => n.href.includes(x.contentId)), u).toBe(false);
    expect((await ids(w.admin.id)).some((n) => n.href.includes(x.contentId))).toBe(true); // o admin ve os dois clientes
  });

  it("no banco: a RLS esconde linhas alheias, so read_at pode mudar, uma vez, e nada se apaga", async () => {
    const mine = (await ids(w.ownerA.id))[0] ?? (await ids(w.collabA.id))[0];
    expect(mine).toBeDefined();
    // Como OUTRA pessoa (colaborador), na conexao do app: nao enxerga a linha e nao consegue altera-la.
    await withOwnRows(appDb, w.admin.id, async (tx) => {
      expect(await tx.notification.count({ where: { id: mine.id } })).toBe(0);
      const upd = await tx.$executeRaw`UPDATE notifications SET read_at = now() WHERE id = ${mine.id}::uuid`;
      expect(Number(upd)).toBe(0);
    });
    // Como a dona do aviso: pode marcar como lido, mas nao mudar o texto nem apagar.
    const owner = (await ownerDb.notification.findUniqueOrThrow({ where: { id: mine.id }, select: { userId: true } })).userId;
    await withOwnRows(appDb, owner, async (tx) => {
      await expect(tx.$executeRaw`UPDATE notifications SET title = 'ADULTERADO' WHERE id = ${mine.id}::uuid`).rejects.toThrow();
    });
    await withOwnRows(appDb, owner, async (tx) => {
      await expect(tx.$executeRaw`DELETE FROM notifications WHERE id = ${mine.id}::uuid`).rejects.toThrow();
    });
    await withOwnRows(appDb, owner, async (tx) => {
      expect(Number(await tx.$executeRaw`UPDATE notifications SET read_at = now() WHERE id = ${mine.id}::uuid AND read_at IS NULL`)).toBeLessThanOrEqual(1);
    });
    await withOwnRows(appDb, owner, async (tx) => {
      await expect(tx.$executeRaw`UPDATE notifications SET read_at = NULL WHERE id = ${mine.id}::uuid`).rejects.toThrow(); // nao volta a "nao lido"
    });
  });

  it("no banco: aviso para quem nao e do cliente e recusado, e criar aviso em outro cliente tambem", async () => {
    // Destinatario de fora do cliente A (dono do B), dentro da transacao do cliente A: o gatilho recusa.
    await expect(
      withTenant(appDb, adminCtx, (s) =>
        s.tx.notification.create({ data: { userId: w.ownerB.id, clientId: w.clientA, clientName: "x", type: "COMMENT_ADDED", title: "t", href: "/portal", } }),
      ),
    ).rejects.toThrow();
    // Cliente B fora do escopo da sessao do cliente A: a RLS de insercao recusa.
    await expect(
      withTenant(appDb, ownerCtx, (s) =>
        s.tx.notification.create({ data: { userId: w.ownerB.id, clientId: w.clientB, clientName: "x", type: "COMMENT_ADDED", title: "t", href: "/portal" } }),
      ),
    ).rejects.toThrow();
    // Destino precisa ser caminho interno: link externo e recusado pelo CHECK.
    await expect(
      withTenant(appDb, adminCtx, (s) =>
        s.tx.notification.create({ data: { userId: w.ownerA.id, clientId: w.clientA, clientName: "x", type: "COMMENT_ADDED", title: "t", href: "https://golpe.example/entrar" } }),
      ),
    ).rejects.toThrow();
    await expect(
      withTenant(appDb, adminCtx, (s) =>
        s.tx.notification.create({ data: { userId: w.ownerA.id, clientId: w.clientA, clientName: "x", type: "COMMENT_ADDED", title: "t", href: "//golpe.example/entrar" } }),
      ),
    ).rejects.toThrow();
  });
});
