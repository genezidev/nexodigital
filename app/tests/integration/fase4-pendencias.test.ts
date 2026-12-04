import { beforeAll, describe, expect, it } from "vitest";
import { resolveTenantContext } from "@/server/authorization/context";
import { withTenant } from "@/server/db/scope";
import { runDaily } from "@/server/services/email-jobs";
import { createFollowUps } from "@/server/services/follow-ups";
import { makeCollaboratorWithApproval, makePhase2, sys, type Phase2Data } from "./helpers/phase2";
import { appDb, makeWorld, ownerDb, type World } from "./helpers/world";

// Spec 0008 contra o banco real: prazos, publico, repeticao, o que para o aviso e isolamento. O "agora" e passado para a
// tarefa (o inicio da situacao quem grava e o gatilho do banco).

let w: World;
let a: Phase2Data;
let b: Phase2Data;
let approver: { id: string };

const DAY = 86_400_000;
const inDays = (n: number) => new Date(Date.now() + n * DAY);
const run = (n: number) => createFollowUps(appDb, inDays(n));
const of = (entityId: string, type?: string) => ownerDb.notification.findMany({ where: { entityId, ...(type ? { type } : {}) } });
const who = async (entityId: string) => (await of(entityId)).map((n) => n.userId);
const countFor = async (entityId: string, userId: string) => (await of(entityId)).filter((n) => n.userId === userId).length;

async function waitingContent(title: string, extra: { visibility?: "INTERNO" | "COMPARTILHADO" } = {}) {
  const row = await sys((tx) => tx.content.create({ data: { clientId: w.clientA, cycleId: a.cycleId, title, format: "ARTE", plannedOn: new Date("2026-11-10T00:00:00Z"), status: "AGUARDANDO_APROVACAO", visibility: "COMPARTILHADO", ...extra } }));
  return row.id;
}
const script = async (title: string, status: "ENVIADO" | "AGUARDANDO_GRAVACAO" | "AGUARDANDO_APROVACAO", clientId = w.clientA) => (await sys((tx) => tx.script.create({ data: { clientId, title, status } }))).id;

beforeAll(async () => {
  w = await makeWorld();
  a = await makePhase2(w.clientA, w.admin.id, w.ownerA.id);
  b = await makePhase2(w.clientB, w.admin.id, w.ownerB.id, a.planId);
  approver = await makeCollaboratorWithApproval(w.clientA);
});

describe("aprovacao parada", () => {
  it("avisa quem aprova no 2o dia e a agencia no 5o; colaborador sem permissao e outro cliente nunca", async () => {
    const id = await waitingContent("parada");
    await run(1);
    expect(await of(id)).toHaveLength(0);
    await run(2);
    expect((await who(id)).sort()).toEqual([w.ownerA.id, approver.id].sort());
    expect(await who(id)).not.toContain(w.collabA.id);
    const mine = (await of(id)).find((n) => n.userId === w.ownerA.id)!;
    expect(mine).toMatchObject({ type: "APPROVAL_PENDING", href: `/portal/contents/${id}`, clientId: w.clientA, detail: "parada" });
    await run(5);
    const agency = (await of(id)).filter((n) => n.userId === w.admin.id);
    expect(agency).toHaveLength(1);
    expect(agency[0].href).toBe(`/admin/contents/${id}?client=${w.clientA}`);
    expect(await who(id)).toContain(w.staffAssignedA.id);
    expect(await who(id)).not.toContain(w.ownerB.id);
    expect(await who(id)).not.toContain(w.staffUnassigned.id);
  });

  it("repete a cada 3 dias, no maximo 3 vezes, e rodar de novo no mesmo dia nao duplica", async () => {
    const id = await waitingContent("repetida");
    for (const [day, expected] of [[2, 1], [2, 1], [3, 1], [4, 1], [5, 2], [7, 2], [8, 3], [11, 3], [40, 3]]) {
      await run(day);
      expect(await countFor(id, w.ownerA.id), `dia ${day}`).toBe(expected);
    }
  });

  it("resolvida para de avisar; voltar a aguardar recomeca a contagem", async () => {
    const id = await waitingContent("resolvida");
    await run(2);
    await sys((tx) => tx.content.update({ where: { id }, data: { status: "EM_REVISAO" } }));
    await run(30);
    expect(await countFor(id, w.ownerA.id)).toBe(1);
    await sys((tx) => tx.content.update({ where: { id }, data: { status: "AGUARDANDO_APROVACAO" } }));
    await run(1);
    expect(await countFor(id, w.ownerA.id)).toBe(1);
    await run(2);
    expect(await countFor(id, w.ownerA.id)).toBe(2);
  });

  it("peca interna nao avisa; roteiro sem peca avisa e leva ao roteiro", async () => {
    const hidden = await waitingContent("interna", { visibility: "INTERNO" });
    const sid = await script("roteiro para aprovar", "AGUARDANDO_APROVACAO");
    await run(6);
    expect(await of(hidden)).toHaveLength(0);
    expect((await of(sid)).find((n) => n.userId === w.ownerA.id)?.href).toBe(`/portal/scripts/${sid}`);
  });

  it("o inicio da situacao e do banco: editar sem mudar a situacao nao reinicia nem aceita valor do app", async () => {
    const id = await waitingContent("inicio");
    const first = (await ownerDb.content.findUniqueOrThrow({ where: { id } })).statusSince;
    await sys((tx) => tx.content.update({ where: { id }, data: { title: "inicio editado", statusSince: new Date("2020-01-01T00:00:00Z") } }));
    expect((await ownerDb.content.findUniqueOrThrow({ where: { id } })).statusSince).toEqual(first);
  });
});

describe("gravacao pendente", () => {
  it("avisa o cliente no 3o dia; so roteiro aguardando gravacao e sem envio", async () => {
    const waiting = await script("falta gravar", "AGUARDANDO_GRAVACAO");
    const onlySent = await script("so enviado", "ENVIADO");
    const sent = await script("ja enviou", "AGUARDANDO_GRAVACAO");
    await sys((tx) => tx.recording.create({ data: { clientId: w.clientA, scriptId: sent, kind: "LINK", externalUrl: "https://drive.google.com/file/d/ficticio", submittedById: w.ownerA.id } }));
    await run(2);
    expect(await of(waiting)).toHaveLength(0);
    await run(3);
    const people = await who(waiting);
    expect(people).toEqual(expect.arrayContaining([w.ownerA.id, w.collabA.id, approver.id]));
    expect(people).not.toContain(w.admin.id);
    expect(people).not.toContain(w.ownerB.id);
    expect((await of(waiting, "RECORDING_PENDING")).length).toBe(people.length);
    expect(await of(onlySent)).toHaveLength(0);
    expect(await of(sent)).toHaveLength(0);
    expect(await of(a.scriptSent)).toHaveLength(0);
    expect(await of(b.scriptSent)).toHaveLength(0);
  });
});

describe("reuniao amanha", () => {
  it("so a compartilhada e agendada, na vespera, uma vez, para cliente e agencia", async () => {
    const make = async (title: string, change: { status?: string; visibility?: string }) => {
      // o banco exige que a reuniao nasca agendada e interna
      const row = await sys((tx) => tx.meeting.create({ data: { clientId: w.clientA, title, startsAt: inDays(10), timezone: "America/Maceio", createdById: w.admin.id, updatedById: w.admin.id } }));
      await sys((tx) => tx.meeting.update({ where: { id: row.id }, data: change }));
      return row.id;
    };
    const ok = await make("planejamento", { visibility: "COMPARTILHADO" });
    const hidden = await make("interna", { visibility: "INTERNO" });
    const off = await make("cancelada", { visibility: "COMPARTILHADO", status: "CANCELADA" });
    await run(8);
    expect(await of(ok)).toHaveLength(0);
    await run(9);
    await run(9);
    const people = await who(ok);
    expect(people).toEqual(expect.arrayContaining([w.ownerA.id, w.collabA.id, w.admin.id, w.staffAssignedA.id]));
    expect(new Set(people).size).toBe(people.length);
    expect(people).not.toContain(w.ownerB.id);
    expect((await of(ok)).find((n) => n.userId === w.ownerA.id)?.href).toBe("/portal/meetings");
    expect(await of(hidden)).toHaveLength(0);
    expect(await of(off, "MEETING_TOMORROW")).toHaveLength(0);
  });
});

describe("ciclo perto do fim", () => {
  // O ciclo dos fixtures e novembro de 2026, cota 12 e nada publicado.
  const at = (day: string) => createFollowUps(appDb, new Date(`${day}T15:00:00Z`));

  it("so a agencia, a 5 dias do fim ou menos, uma vez; cliente suspenso e cota cumprida nao avisam", async () => {
    await at("2026-11-24");
    expect(await of(a.cycleId)).toHaveLength(0);
    await ownerDb.client.update({ where: { id: w.clientB }, data: { status: "SUSPENDED" } });
    await at("2026-11-25");
    await at("2026-11-27");
    await ownerDb.client.update({ where: { id: w.clientB }, data: { status: "ACTIVE" } });
    const people = await who(a.cycleId);
    expect(people).toContain(w.admin.id);
    expect(people).not.toContain(w.ownerA.id);
    expect(new Set(people).size).toBe(people.length);
    expect((await of(a.cycleId))[0].detail).toBe("11/2026: 0 de 12 entregas publicadas; faltam 5 dia(s).");
    expect(await of(b.cycleId)).toHaveLength(0);
    await sys((tx) => tx.editorialCycle.update({ where: { id: b.cycleId }, data: { quota: 0 } }));
    await at("2026-11-28");
    expect(await of(b.cycleId)).toHaveLength(0);
  });
});

describe("controle e tarefa diaria", () => {
  it("a pessoa do cliente nao le nem mexe no controle de repeticao", async () => {
    await waitingContent("controle");
    await run(2);
    expect(await ownerDb.itemFollowup.count()).toBeGreaterThan(0);
    const ctx = await resolveTenantContext(appDb, { userId: w.ownerA.id, activeClientId: w.clientA });
    await withTenant(appDb, ctx, async (s) => {
      expect(await s.tx.itemFollowup.findMany()).toHaveLength(0);
      expect((await s.tx.itemFollowup.updateMany({ data: { sent: 1 } })).count).toBe(0);
    });
  });

  it("a tarefa diaria inclui os lembretes sem erro", async () => {
    const id = await waitingContent("na tarefa");
    const out = await runDaily(appDb, inDays(2), async () => undefined);
    expect(out.errors).toEqual([]);
    expect(out.followUps).toBeGreaterThan(0);
    expect(await who(id)).toContain(w.ownerA.id);
  });
});
