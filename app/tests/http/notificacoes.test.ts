import { beforeAll, describe, expect, it } from "vitest";
import { makeAwaitingContent } from "../integration/helpers/phase2";
import { err, http } from "./helpers/http";
import { makePhase2World, ownerDb, type Phase2World } from "./helpers/phase2";

// Sino de notificacoes por HTTP real (app compilado): a decisao do cliente gera o aviso da agencia; cada pessoa le e
// marca so os proprios; sem sessao 401; origem errada recusada; limite do parametro e do id.

let x: Phase2World;

beforeAll(async () => {
  x = await makePhase2World();
});

type Payload = { unread: number; items: { id: string; clientName: string; type: string; title: string; detail: string | null; href: string; readAt: string | null; createdAt: string }[] };
const mine = async (who: keyof Phase2World["cookie"], q = "") => (await http(`/api/me/notifications${q}`, { cookie: x.cookie[who] })).json as Payload;

describe("sino por HTTP", () => {
  it("o aviso nasce da acao real: o dono aprova e o admin e o staff atribuido recebem; o formato da API e fechado", async () => {
    const c = await makeAwaitingContent(x.w.clientA, x.a.cycleId, x.w.admin.id);
    const before = (await mine("admin")).unread;
    const res = await http(`/api/portal/contents/${c.contentId}/versions/${c.versionId}/decision`, { method: "POST", cookie: x.cookie.ownerA, body: { decision: "APROVADO" } });
    expect(res.status).toBe(201);

    const admin = await mine("admin");
    expect(admin.unread).toBe(before + 1);
    const item = admin.items.find((n) => n.href.includes(c.contentId))!;
    expect(item).toMatchObject({ type: "CONTENT_APPROVED", title: "Peça aprovada pelo cliente", readAt: null });
    expect(item.href).toBe(`/admin/contents/${c.contentId}?client=${x.w.clientA}`);
    expect(Object.keys(item).sort()).toEqual(["clientName", "createdAt", "detail", "href", "id", "readAt", "title", "type"]);
    expect((await mine("staffA")).items.some((n) => n.href.includes(c.contentId))).toBe(true);
    // Quem nao deve ver: dono (decidiu), colaborador comum, staff livre e o outro cliente.
    for (const who of ["ownerA", "collabA", "staffFree", "ownerB"] as const) {
      expect((await mine(who)).items.some((n) => n.href.includes(c.contentId)), who).toBe(false);
    }
  });

  it("marcar como lido: o proprio aviso muda o contador; aviso alheio nao muda nada; marcar todas so afeta quem pediu", async () => {
    const adminItems = (await mine("admin")).items;
    const target = adminItems.find((n) => n.readAt === null)!;
    expect(target).toBeDefined();

    const other = await http(`/api/me/notifications/${target.id}/read`, { method: "POST", cookie: x.cookie.staffA, body: {} });
    expect(other.status).toBe(200);
    expect((other.json as { updated: number }).updated).toBe(0);
    expect((await mine("admin")).items.find((n) => n.id === target.id)!.readAt).toBeNull();

    const own = await http(`/api/me/notifications/${target.id}/read`, { method: "POST", cookie: x.cookie.admin, body: {} });
    expect((own.json as { updated: number }).updated).toBe(1);
    expect((await mine("admin")).items.find((n) => n.id === target.id)!.readAt).not.toBeNull();

    const staffUnread = (await mine("staffA")).unread;
    expect(staffUnread).toBeGreaterThan(0);
    const all = await http("/api/me/notifications/read-all", { method: "POST", cookie: x.cookie.admin, body: {} });
    expect(all.status).toBe(200);
    expect((await mine("admin")).unread).toBe(0);
    expect((await mine("staffA")).unread).toBe(staffUnread);
  });

  it("sem sessao: 401 em tudo; outra origem (CSRF) nao marca nada; id malformado: 404; limite invalido: erro de validacao", async () => {
    expect((await http("/api/me/notifications")).status).toBe(401);
    expect((await http("/api/me/notifications/read-all", { method: "POST", body: {} })).status).toBe(401);
    const c = await makeAwaitingContent(x.w.clientA, x.a.cycleId, x.w.admin.id);
    await http(`/api/portal/contents/${c.contentId}/versions/${c.versionId}/decision`, { method: "POST", cookie: x.cookie.ownerA, body: { decision: "APROVADO" } });
    const unread = (await mine("admin")).unread;
    expect(unread).toBeGreaterThan(0);
    const csrf = await http("/api/me/notifications/read-all", { method: "POST", cookie: x.cookie.admin, origin: "https://outro-site.example", body: {} });
    expect(csrf.status).toBeGreaterThanOrEqual(400);
    expect((await mine("admin")).unread).toBe(unread);
    expect((await http("/api/me/notifications/nao-e-uuid/read", { method: "POST", cookie: x.cookie.admin, body: {} })).status).toBe(404);
    const bad = await http("/api/me/notifications?limit=9999", { cookie: x.cookie.admin });
    expect(bad.status).toBe(422);
    err(bad);
  });

  it("cada pessoa recebe so o que e dela: nenhum aviso de um cliente aparece para o outro, em nenhuma resposta", async () => {
    const aIds = new Set((await ownerDb.notification.findMany({ where: { clientId: x.w.clientA }, select: { id: true } })).map((n) => n.id));
    const ownerB = await http("/api/me/notifications?limit=50", { cookie: x.cookie.ownerB });
    for (const n of (ownerB.json as Payload).items) expect(aIds.has(n.id)).toBe(false);
    expect(ownerB.text).not.toContain(x.w.clientA);
  });
});
