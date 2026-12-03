import { beforeAll, describe, expect, it } from "vitest";
import { resolveTenantContext } from "@/server/authorization/context";
import { ForbiddenError, NotFoundError } from "@/server/errors";
import { registerPublishedPost, removeRegisteredPost, transitionContent } from "@/server/services/contents";
import { pagePublishedPostsFor } from "@/server/services/queries";
import { makePhase2, sys, type Phase2Data } from "./helpers/phase2";
import { appDb, makeWorld, ownerDb, type World } from "./helpers/world";

// Spec 0007: "Meus posts" so lista o que a pessoa ja pode ver.

let w: World;
let a: Phase2Data;
let b: Phase2Data;
const ctxOf = (userId: string, clientId: string) => resolveTenantContext(appDb, { userId, activeClientId: clientId });
const url = (n: string) => `https://www.instagram.com/p/ficticio-${n}/`;

async function content(clientId: string, cycleId: string, title: string, status: "PUBLICADO" | "ANALISADO" | "APROVADO", extra: { visibility?: "INTERNO" | "COMPARTILHADO"; publicationUrl?: string | null; publishedAt?: Date } = {}) {
  await sys((tx) =>
    tx.content.create({
      data: { clientId, cycleId, title, format: "ARTE", plannedOn: new Date("2026-11-10T00:00:00Z"), status, visibility: "COMPARTILHADO", publicationUrl: url(title), publishedAt: new Date("2026-11-10T15:00:00Z"), ...extra },
    }),
  );
}

beforeAll(async () => {
  w = await makeWorld();
  a = await makePhase2(w.clientA, w.admin.id, w.ownerA.id);
  b = await makePhase2(w.clientB, w.admin.id, w.ownerB.id, a.planId);
  await content(w.clientA, a.cycleId, "antiga", "PUBLICADO", { publishedAt: new Date("2026-11-01T15:00:00Z") });
  await content(w.clientA, a.cycleId, "recente", "ANALISADO", { publishedAt: new Date("2026-11-25T15:00:00Z") });
  await content(w.clientA, a.cycleId, "interna", "PUBLICADO", { visibility: "INTERNO" });
  await content(w.clientA, a.cycleId, "sem-link", "PUBLICADO", { publicationUrl: null });
  await content(w.clientA, a.cycleId, "so-aprovada", "APROVADO");
  await content(w.clientB, b.cycleId, "de-outro", "PUBLICADO");
});

const titles = async (userId: string, clientId: string, page = 1, pageSize = 12) => {
  const r = await pagePublishedPostsFor(appDb, await ctxOf(userId, clientId), { page, pageSize });
  return { titles: r.items.map((i) => i.title), total: r.total, items: r.items };
};

describe("meus posts", () => {
  it("dono e colaborador veem so as publicadas ou analisadas, compartilhadas e com link, da mais recente para a mais antiga", async () => {
    for (const person of [w.ownerA, w.collabA]) {
      const r = await titles(person.id, w.clientA);
      expect(r.titles).toEqual(["recente", "antiga"]);
      expect(r.total).toBe(2);
      for (const item of r.items) expect(Object.keys(item)).not.toContain("internalNotes");
    }
    expect((await titles(w.ownerB.id, w.clientB)).titles).toEqual(["de-outro"]);
  });

  it("pagina no servidor", async () => {
    expect((await titles(w.ownerA.id, w.clientA, 2, 1)).titles).toEqual(["antiga"]);
  });

  it("pessoa de um cliente nao abre o contexto de outro", async () => {
    await expect(ctxOf(w.ownerA.id, w.clientB)).rejects.toThrow();
  });
});

describe("registrar post ja publicado", () => {
  const input = (over: Record<string, unknown> = {}) => ({ cycleId: a.cycleId, title: "Post antigo", publicationUrl: url("registro"), publishedOn: "2026-10-05", format: "ARTE" as const, channel: "INSTAGRAM" as const, ...over });

  it("nasce publicada, compartilhada, fora da cota, marcada, sem versao, sem aprovacao e sem aviso; o cliente ve", async () => {
    const admin = await ctxOf(w.admin.id, w.clientA);
    const before = await ownerDb.notification.count({ where: { clientId: w.clientA } });
    const { id } = await registerPublishedPost(appDb, admin, input());
    const row = await ownerDb.content.findUniqueOrThrow({ where: { id }, include: { versions: true, approvals: true } });
    expect(row).toMatchObject({ status: "PUBLICADO", visibility: "COMPARTILHADO", countsTowardQuota: false, registeredPublished: true, currentVersionId: null });
    expect(row.versions).toHaveLength(0);
    expect(row.approvals).toHaveLength(0);
    expect(row.publishedAt?.toISOString()).toBe("2026-10-05T12:00:00.000Z");
    expect(await ownerDb.notification.count({ where: { clientId: w.clientA } })).toBe(before);
    expect(await ownerDb.auditLog.count({ where: { action: "content.post_registered", entityId: id } })).toBe(1);
    const mine = await titles(w.ownerA.id, w.clientA);
    expect(mine.items.find((i) => i.id === id)).toMatchObject({ registeredPublished: true });
    // segue para ANALISADO como qualquer publicada
    await transitionContent(appDb, admin, id, "ANALISADO");
  });

  it("recusa repetido, outro dominio, http, futuro, antigo demais, ciclo de outro cliente e pessoa do cliente", async () => {
    const admin = await ctxOf(w.admin.id, w.clientA);
    await registerPublishedPost(appDb, admin, input({ publicationUrl: url("unico") }));
    await expect(registerPublishedPost(appDb, admin, input({ publicationUrl: url("unico") }))).rejects.toMatchObject({ code: "POST_ALREADY_REGISTERED" });
    for (const bad of ["https://exemplo.com.br/p/x", "http://www.instagram.com/p/x/", "javascript:alert(1)"]) {
      await expect(registerPublishedPost(appDb, admin, input({ publicationUrl: bad }))).rejects.toMatchObject({ code: "PUBLICATION_URL_INVALID" });
    }
    await expect(registerPublishedPost(appDb, admin, input({ publicationUrl: url("futuro"), publishedOn: "2027-06-01" }), new Date("2026-12-03T00:00:00Z"))).rejects.toMatchObject({ code: "FUTURE_PUBLICATION" });
    await expect(registerPublishedPost(appDb, admin, input({ publicationUrl: url("velho"), publishedOn: "2010-01-01" }))).rejects.toMatchObject({ code: "PUBLICATION_TOO_OLD" });
    await expect(registerPublishedPost(appDb, admin, input({ publicationUrl: url("alheio"), cycleId: b.cycleId }))).rejects.toBeInstanceOf(NotFoundError);
    await expect(registerPublishedPost(appDb, await ctxOf(w.ownerA.id, w.clientA), input({ publicationUrl: url("dono") }))).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("o banco nao deixa marcar peca do fluxo nem tirar a marca", async () => {
    const admin = await ctxOf(w.admin.id, w.clientA);
    const { id } = await registerPublishedPost(appDb, admin, input({ publicationUrl: url("marca") }));
    await expect(sys((tx) => tx.content.update({ where: { id }, data: { registeredPublished: false } }))).rejects.toThrow(/marca de registro/);
    await expect(sys((tx) => tx.content.update({ where: { id: a.contentShared }, data: { registeredPublished: true } }))).rejects.toThrow(/marca de registro/);
    await expect(
      sys((tx) => tx.content.create({ data: { clientId: w.clientA, cycleId: a.cycleId, title: "sem link", format: "ARTE", plannedOn: new Date("2026-10-05T00:00:00Z"), registeredPublished: true } })),
    ).rejects.toThrow(/contents_registered_check/);
  });
});

describe("remover registro feito por engano", () => {
  const input = (n: string) => ({ cycleId: a.cycleId, title: `Registro ${n}`, publicationUrl: url(n), publishedOn: "2026-10-05", format: "ARTE" as const, channel: "INSTAGRAM" as const });

  it("some para o cliente, fica cancelado e marcado na agencia, entra na auditoria e libera o link", async () => {
    const admin = await ctxOf(w.admin.id, w.clientA);
    const { id } = await registerPublishedPost(appDb, admin, input("engano"));
    await removeRegisteredPost(appDb, admin, id);
    expect(await ownerDb.content.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "CANCELADO", visibility: "INTERNO", registeredPublished: true });
    for (const person of [w.ownerA, w.collabA]) expect((await titles(person.id, w.clientA, 1, 50)).items.map((i) => i.id)).not.toContain(id);
    expect(await ownerDb.auditLog.count({ where: { action: "content.post_removed", entityId: id } })).toBe(1);
    await expect(removeRegisteredPost(appDb, admin, id)).rejects.toMatchObject({ code: "ALREADY_REMOVED" });
    await registerPublishedPost(appDb, admin, input("engano"));
  });

  it("tambem remove o registro ja analisado", async () => {
    const admin = await ctxOf(w.admin.id, w.clientA);
    const { id } = await registerPublishedPost(appDb, admin, input("analisado"));
    await transitionContent(appDb, admin, id, "ANALISADO");
    await removeRegisteredPost(appDb, admin, id);
    expect((await ownerDb.content.findUniqueOrThrow({ where: { id } })).status).toBe("CANCELADO");
  });

  it("recusa peca do fluxo, pessoa do cliente e peca de outro cliente", async () => {
    const admin = await ctxOf(w.admin.id, w.clientA);
    await expect(removeRegisteredPost(appDb, admin, a.contentShared)).rejects.toMatchObject({ code: "NOT_A_REGISTRATION" });
    const { id } = await registerPublishedPost(appDb, admin, input("protegido"));
    await expect(removeRegisteredPost(appDb, await ctxOf(w.ownerA.id, w.clientA), id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(removeRegisteredPost(appDb, await ctxOf(w.admin.id, w.clientB), id)).rejects.toBeInstanceOf(NotFoundError);
    expect((await ownerDb.content.findUniqueOrThrow({ where: { id } })).status).toBe("PUBLICADO");
  });

  it("o banco nao aceita registro removido que continue compartilhado", async () => {
    const admin = await ctxOf(w.admin.id, w.clientA);
    const { id } = await registerPublishedPost(appDb, admin, input("restricao"));
    await expect(sys((tx) => tx.content.update({ where: { id }, data: { status: "CANCELADO" } }))).rejects.toThrow(/contents_registered_check/);
  });
});
