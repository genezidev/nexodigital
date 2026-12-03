import { beforeAll, describe, expect, it } from "vitest";
import { generateVAPIDKeys } from "web-push";
import { resolveTenantContext, type TenantContext } from "@/server/authorization/context";
import { withOwnRows, withTenant } from "@/server/db/scope";
import { instantToZoned } from "@/server/domain/meeting-state";
import { ConflictError, DomainRuleError, ForbiddenError, NotFoundError } from "@/server/errors";
import { previewClientPurge, purgeClient } from "@/server/services/purge";
import { drainPush, subscribePush, unsubscribePush, type PushDevice, type SendPushFn } from "@/server/services/push";
import { cancelReminder, createReminder, listReminders, runDueReminders, type ReminderInput } from "@/server/services/reminders";
import { civilDate } from "./helpers/dates";
import { makeStaffAssigned } from "./helpers/phase2";
import { appDb, makeWorld, ownerDb, type World } from "./helpers/world";

// Spec 0006: lembretes agendados e push no aparelho, provados no banco de teste com o papel do app.

let w: World;
let admin: TenantContext;
let adminB: TenantContext;
const ctxOf = (userId: string, clientId: string) => resolveTenantContext(appDb, { userId, activeClientId: clientId });
const later = (days: number) => new Date(Date.now() + days * 86_400_000);
const input = (over: Partial<ReminderInput> = {}): ReminderInput => ({ title: "Enviar o video", message: "Ate o fim do dia.", date: civilDate(2), time: "09:00", target: "ROTEIROS", audience: "CLIENT_ALL", repeat: "NENHUMA", ...over });
const noticesOf = (reminderId: string) => ownerDb.notification.findMany({ where: { entityId: reminderId }, orderBy: { createdAt: "asc" } });
const rowOf = (id: string) => ownerDb.scheduledReminder.findUniqueOrThrow({ where: { id } });

let seq = 0;
function device(): PushDevice {
  seq += 1;
  return { endpoint: `https://fcm.googleapis.com/fcm/send/teste-${Date.now()}-${seq}`, p256dh: `B${"a".repeat(86)}`, auth: "a".repeat(22) };
}
async function session(userId: string, impersonatedBy: string | null = null) {
  seq += 1;
  const token = `push-${userId}-${Date.now()}-${seq}`;
  const row = await ownerDb.session.create({ data: { userId, token, impersonatedBy, expiresAt: later(1) } });
  return { id: row.id, token };
}
const devicesOf = (userId: string) => ownerDb.pushSubscription.findMany({ where: { userId } });
const queueOf = (userId: string) => ownerDb.pushOutbox.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });

beforeAll(async () => {
  const keys = generateVAPIDKeys();
  process.env.VAPID_PUBLIC_KEY = keys.publicKey;
  process.env.VAPID_PRIVATE_KEY = keys.privateKey;
  w = await makeWorld();
  admin = await ctxOf(w.admin.id, w.clientA);
  adminB = await ctxOf(w.admin.id, w.clientB);
});

describe("quem agenda", () => {
  it("ADMIN e STAFF atribuido criam; pessoa do cliente nao cria, nao lista, nao cancela e a RLS nao mostra nada", async () => {
    const staff = await makeStaffAssigned(w.clientA, "staff-lembrete");
    const staffCtx = await ctxOf(staff.id, w.clientA);
    const { id } = await createReminder(appDb, staffCtx, input({ title: "Do funcionario" }));
    expect((await rowOf(id)).createdById).toBe(staff.id);
    for (const userId of [w.ownerA.id, w.collabA.id]) {
      const ctx = await ctxOf(userId, w.clientA);
      await expect(createReminder(appDb, ctx, input())).rejects.toBeInstanceOf(ForbiddenError);
      await expect(listReminders(appDb, ctx)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(cancelReminder(appDb, ctx, id)).rejects.toBeInstanceOf(ForbiddenError);
      expect(await withTenant(appDb, ctx, (s) => s.tx.scheduledReminder.count())).toBe(0);
    }
    await expect(cancelReminder(appDb, adminB, id)).rejects.toBeInstanceOf(NotFoundError);
    expect(await withTenant(appDb, adminB, (s) => s.tx.scheduledReminder.count({ where: { id } }))).toBe(0);
    await cancelReminder(appDb, admin, id);
    await expect(cancelReminder(appDb, admin, id)).rejects.toBeInstanceOf(ConflictError);
    await expect(ownerDb.$executeRaw`UPDATE scheduled_reminders SET status = 'AGENDADO', next_run_at = now() WHERE id = ${id}::uuid`).rejects.toThrow();
  });

  it("recusa passado, mais de um ano e Financeiro para todos", async () => {
    await expect(createReminder(appDb, admin, input({ date: civilDate(-1) }))).rejects.toMatchObject({ code: "PAST_TIME" });
    await expect(createReminder(appDb, admin, input({ date: civilDate(400) }))).rejects.toMatchObject({ code: "TOO_FAR" });
    await expect(createReminder(appDb, admin, input({ target: "FINANCEIRO" }))).rejects.toBeInstanceOf(DomainRuleError);
  });
});

describe("disparo", () => {
  it("na hora vai para o sino e a fila de e-mail de cada pessoa ativa, uma vez so", async () => {
    const { id } = await createReminder(appDb, admin, input());
    await runDueReminders(appDb, new Date());
    expect(await noticesOf(id)).toHaveLength(0);
    await Promise.all([runDueReminders(appDb, later(3)), runDueReminders(appDb, later(3))]);
    await runDueReminders(appDb, later(3));
    const notices = await noticesOf(id);
    expect(notices.map((n) => n.userId).sort()).toEqual([w.ownerA.id, w.collabA.id].sort());
    expect(notices[0]).toMatchObject({ type: "REMINDER", title: "Enviar o video", detail: "Ate o fim do dia.", href: "/portal/scripts", clientId: w.clientA });
    expect(await ownerDb.emailOutbox.count({ where: { notificationId: { in: notices.map((n) => n.id) } } })).toBe(2);
    expect(await rowOf(id)).toMatchObject({ status: "CONCLUIDO", nextRunAt: null, sentCount: 1, lastRecipients: 2 });
  });

  it("so o responsavel quando escolhido; conta bloqueada fica de fora; semanal avanca uma semana", async () => {
    await ownerDb.user.update({ where: { id: w.collabA.id }, data: { banned: true } });
    const all = await createReminder(appDb, admin, input({ repeat: "SEMANAL" }));
    const owners = await createReminder(appDb, admin, input({ audience: "CLIENT_OWNERS", target: "FINANCEIRO" }));
    const first = (await rowOf(all.id)).nextRunAt!;
    await runDueReminders(appDb, later(3));
    await ownerDb.user.update({ where: { id: w.collabA.id }, data: { banned: false } });
    expect((await noticesOf(all.id)).map((n) => n.userId)).toEqual([w.ownerA.id]);
    expect((await noticesOf(owners.id)).map((n) => [n.userId, n.href])).toEqual([[w.ownerA.id, "/portal/finance"]]);
    const row = await rowOf(all.id);
    expect(row.status).toBe("AGENDADO");
    expect(row.nextRunAt!.getTime() - first.getTime()).toBe(7 * 86_400_000);
    expect(instantToZoned(row.nextRunAt!, row.timezone).time).toBe("09:00");
    await cancelReminder(appDb, admin, all.id);
  });

  it("cliente inativo nao recebe e o lembrete cancelado nao dispara", async () => {
    const inactive = await createReminder(appDb, adminB, input());
    const cancelled = await createReminder(appDb, admin, input());
    await cancelReminder(appDb, admin, cancelled.id);
    const status = (await ownerDb.client.findUniqueOrThrow({ where: { id: w.clientB } })).status;
    await ownerDb.client.update({ where: { id: w.clientB }, data: { status: "SUSPENDED" } });
    await runDueReminders(appDb, later(3));
    await ownerDb.client.update({ where: { id: w.clientB }, data: { status } });
    expect(await noticesOf(inactive.id)).toHaveLength(0);
    expect(await noticesOf(cancelled.id)).toHaveLength(0);
    expect(await rowOf(inactive.id)).toMatchObject({ status: "CONCLUIDO", sentCount: 0, lastSentAt: null });
  });
});

describe("push", () => {
  it("inscreve so endereco conhecido, nunca em sessao de suporte, e o app nao insere nem le o aparelho alheio", async () => {
    const s = await session(w.ownerA.id);
    await expect(subscribePush(appDb, w.ownerA.id, s.token, { ...device(), endpoint: "https://exemplo.test/push/abcdefghij" })).rejects.toMatchObject({ code: "PUSH_ENDPOINT" });
    await expect(withOwnRows(appDb, w.ownerA.id, (tx) => tx.$queryRaw`SELECT push_subscribe('https://exemplo.test/push/abcdefghij', ${`B${"a".repeat(86)}`}, ${"a".repeat(22)}, ${s.token})::text`)).rejects.toThrow();
    const support = await session(w.ownerA.id, w.admin.id);
    await expect(subscribePush(appDb, w.ownerA.id, support.token, device())).rejects.toThrow();
    // sessao de outra pessoa nao serve
    await expect(subscribePush(appDb, w.collabA.id, s.token, device())).rejects.toThrow();
    const d = device();
    await expect(withOwnRows(appDb, w.ownerA.id, (tx) => tx.pushSubscription.create({ data: { userId: w.ownerA.id, sessionId: s.id, ...d } }))).rejects.toThrow();
    await subscribePush(appDb, w.ownerA.id, s.token, d);
    expect(await withOwnRows(appDb, w.collabA.id, (tx) => tx.pushSubscription.count())).toBe(0);
    await unsubscribePush(appDb, w.collabA.id, d.endpoint);
    expect(await devicesOf(w.ownerA.id)).toHaveLength(1);
    // o mesmo aparelho passa para quem entrar nele
    const other = await session(w.collabA.id);
    await subscribePush(appDb, w.collabA.id, other.token, d);
    expect(await devicesOf(w.ownerA.id)).toHaveLength(0);
    expect(await devicesOf(w.collabA.id)).toHaveLength(1);
    // sair da conta (sessao apagada) desliga o aparelho
    await ownerDb.session.delete({ where: { id: other.id } });
    expect(await devicesOf(w.collabA.id)).toHaveLength(0);
  });

  it("o aviso vai ao aparelho uma vez; aviso lido nao vai; inscricao morta sai; falha repete ate desistir", async () => {
    const s = await session(w.ownerA.id);
    const d = device();
    await subscribePush(appDb, w.ownerA.id, s.token, d);
    await createReminder(appDb, admin, input({ audience: "CLIENT_OWNERS" }));
    await runDueReminders(appDb, later(3));
    const sent: { endpoint: string; payload: Record<string, string> }[] = [];
    // A fila e global (pode haver sobra de outra execucao no banco de teste): conta-se so o que foi para ESTE aparelho.
    const ok: SendPushFn = async (to, payload) => void (to.endpoint === d.endpoint && sent.push({ endpoint: to.endpoint, payload: JSON.parse(payload) }));
    const soon = () => new Date(Date.now() + 1000);
    await drainPush(appDb, soon(), ok);
    await drainPush(appDb, soon(), ok);
    expect(sent).toEqual([{ endpoint: d.endpoint, payload: { title: "Enviar o video", body: "Ate o fim do dia.", href: "/portal/scripts" } }]);
    expect((await queueOf(w.ownerA.id)).map((q) => q.status)).toEqual(["SENT"]);

    const read = await createReminder(appDb, admin, input({ audience: "CLIENT_OWNERS" }));
    await runDueReminders(appDb, later(3));
    await ownerDb.$executeRaw`UPDATE notifications SET read_at = now() WHERE entity_id = ${read.id}`;
    await drainPush(appDb, soon(), ok);
    expect(sent).toHaveLength(1);
    expect((await queueOf(w.ownerA.id)).at(-1)!.status).toBe("SKIPPED");

    await createReminder(appDb, admin, input({ audience: "CLIENT_OWNERS" }));
    await runDueReminders(appDb, later(3));
    const down: SendPushFn = async () => Promise.reject(Object.assign(new Error("fora"), { statusCode: 503 }));
    for (const minutes of [0, 10, 20]) await drainPush(appDb, new Date(Date.now() + 1000 + minutes * 60_000), down);
    expect((await queueOf(w.ownerA.id)).at(-1)).toMatchObject({ status: "FAILED", attempts: 3 });
    expect(await devicesOf(w.ownerA.id)).toHaveLength(1);

    await createReminder(appDb, admin, input({ audience: "CLIENT_OWNERS" }));
    await runDueReminders(appDb, later(3));
    const gone: SendPushFn = async () => Promise.reject(Object.assign(new Error("sumiu"), { statusCode: 410 }));
    const result = await drainPush(appDb, soon(), gone);
    expect(result.removed).toBeGreaterThanOrEqual(1);
    expect(await devicesOf(w.ownerA.id)).toHaveLength(0);
  });
});

describe("exclusao definitiva", () => {
  it("cliente com lembretes, aparelho inscrito e fila de push e excluido sem sobras", async () => {
    const s = await session(w.ownerB.id);
    await subscribePush(appDb, w.ownerB.id, s.token, device());
    await createReminder(appDb, adminB, input({ audience: "CLIENT_OWNERS" }));
    await createReminder(appDb, adminB, input({ audience: "CLIENT_OWNERS", repeat: "MENSAL" }));
    await runDueReminders(appDb, later(3));
    expect((await queueOf(w.ownerB.id)).length).toBeGreaterThan(0);
    const name = (await ownerDb.client.findUniqueOrThrow({ where: { id: w.clientB } })).name;
    const actor = { userId: w.admin.id, role: "ADMIN" as const, name: "Admin", email: w.admin.email };
    await previewClientPurge(appDb, actor, w.clientB);
    expect(await ownerDb.scheduledReminder.count({ where: { clientId: w.clientB } })).toBe(3);
    await purgeClient(appDb, actor, w.clientB, name);
    expect(await ownerDb.scheduledReminder.count({ where: { clientId: w.clientB } })).toBe(0);
    expect(await queueOf(w.ownerB.id)).toHaveLength(0);
    expect(await devicesOf(w.ownerB.id)).toHaveLength(0);
  });
});
