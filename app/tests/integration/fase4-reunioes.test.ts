import { beforeAll, describe, expect, it } from "vitest";
import { resolveTenantContext, type TenantContext } from "@/server/authorization/context";
import { withTenant } from "@/server/db/scope";
import { ConflictError, ForbiddenError } from "@/server/errors";
import { addDecision, addTask, createMeeting, editMeeting, loadMeetings, loadNextMeeting, saveMinutes, setMeetingStatus, setMeetingVisibility, updateTask } from "@/server/services/meetings";
import { loadMyNotifications } from "@/server/services/notifications";
import { makeStaffAssigned } from "./helpers/phase2";
import { appDb, makeWorld, ownerDb, type World } from "./helpers/world";

// Reunioes (spec 0005, P4) contra o banco real: nasce agendada e interna, so o ADMIN compartilha, o cliente so ve compartilhada e nao
// cancelada com as decisoes e as tarefas do lado dele, ata e decisao so depois de realizada, texto congelado, aviso no sino e isolamento.

let w: World;
let admin: TenantContext;
let staff: TenantContext;
let owner: TenantContext;
let collab: TenantContext;
let adminB: TenantContext;

const ctxOf = (userId: string, clientId: string) => resolveTenantContext(appDb, { userId, activeClientId: clientId });
const base = { title: "Alinhamento mensal", date: "2026-11-10", time: "14:30", timezone: "America/Maceio", durationMinutes: 45, link: "https://meet.exemplo.com.br/abc", agenda: "Resultados do mês.", participants: ["Ana", "Bruno", "Ana"] };
const mk = (ctx: TenantContext = admin, over: Record<string, unknown> = {}) => createMeeting(appDb, ctx, { ...base, ...over } as never);
const seenBy = async (ctx: TenantContext) => (await loadMeetings(appDb, ctx)).map((m) => m.id);
const types = async (userId: string) => (await loadMyNotifications(appDb, userId, 50)).items.map((n) => n.type);

beforeAll(async () => {
  w = await makeWorld();
  const staffUser = await makeStaffAssigned(w.clientA, "staff-reun");
  admin = await ctxOf(w.admin.id, w.clientA);
  adminB = await ctxOf(w.admin.id, w.clientB);
  staff = await ctxOf(staffUser.id, w.clientA);
  owner = await ctxOf(w.ownerA.id, w.clientA);
  collab = await ctxOf(w.collabA.id, w.clientA);
});

describe("criacao e papeis", () => {
  it("nasce agendada e interna; hora guardada no fuso; participantes sem repeticao; STAFF agenda; cliente nao escreve", async () => {
    const { id } = await mk(staff);
    const row = (await loadMeetings(appDb, admin)).find((m) => m.id === id)!;
    expect(row).toMatchObject({ status: "AGENDADA", visibility: "INTERNO", minutes: null, timezone: "America/Maceio", localDate: "2026-11-10", localTime: "14:30", startsAt: "2026-11-10T17:30:00.000Z", participants: ["Ana", "Bruno"] });
    await expect(mk(owner)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(mk(collab)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(mk(admin, { title: "  " })).rejects.toMatchObject({ code: "TITLE_REQUIRED" });
    await expect(mk(admin, { date: "2026-02-31" })).rejects.toMatchObject({ code: "INVALID_DATE" });
    await expect(mk(admin, { time: "25:00" })).rejects.toMatchObject({ code: "INVALID_TIME" });
    await expect(mk(admin, { timezone: "Marte/Olympus" })).rejects.toMatchObject({ code: "INVALID_TIME" });
    await expect(mk(admin, { link: "http://inseguro.example" })).rejects.toMatchObject({ code: "INVALID_LINK" });
    await expect(mk(admin, { durationMinutes: 2 })).rejects.toMatchObject({ code: "INVALID_DURATION" });
    await expect(mk(admin, { participants: Array.from({ length: 21 }, (_, i) => `P${i}`) })).rejects.toMatchObject({ code: "TOO_MANY" });
  });

  it("o banco recusa reuniao que ja nasce realizada, compartilhada ou com ata (SQL direto)", async () => {
    const ins = (cols: string, vals: string) =>
      ownerDb.$executeRawUnsafe(`INSERT INTO meetings (client_id, title, starts_at, timezone, created_by_id, updated_by_id${cols}) VALUES ('${w.clientA}', 't', now(), 'America/Maceio', '${w.admin.id}', '${w.admin.id}'${vals})`);
    await expect(ins(", status, held_at", ", 'REALIZADA', now()")).rejects.toThrow();
    await expect(ins(", visibility", ", 'COMPARTILHADO'")).rejects.toThrow();
    await expect(ins(", minutes", ", 'ata'")).rejects.toThrow();
  });
});

describe("visibilidade para o cliente", () => {
  let id: string;

  it("interna ou realizada-mas-interna: o cliente nao ve nada", async () => {
    id = (await mk(admin)).id;
    expect(await seenBy(owner)).not.toContain(id);
    await setMeetingStatus(appDb, staff, id, { to: "REALIZADA", minutes: "Ata inicial." });
    await addDecision(appDb, staff, id, "Subir o orçamento de conteúdo.");
    await addTask(appDb, staff, id, { title: "Enviar fotos do espaço", ownerSide: "CLIENTE", ownerName: "Ana", dueOn: "2026-11-20" });
    await addTask(appDb, staff, id, { title: "Nota interna da agência", ownerSide: "AGENCIA" });
    expect(await seenBy(owner)).not.toContain(id);
    expect(await seenBy(admin)).toContain(id);
  });

  it("so o ADMIN compartilha; o dono e o colaborador veem a ata, as decisoes e SO as tarefas do cliente; aviso no sino", async () => {
    await expect(setMeetingVisibility(appDb, staff, id, "COMPARTILHADO")).rejects.toBeInstanceOf(ForbiddenError);
    await setMeetingVisibility(appDb, admin, id, "COMPARTILHADO");
    for (const who of [owner, collab]) {
      const seen = (await loadMeetings(appDb, who)).find((m) => m.id === id)!;
      expect(seen).toMatchObject({ status: "REALIZADA", visibility: "COMPARTILHADO", minutes: "Ata inicial.", agenda: "Resultados do mês." });
      expect(seen.decisions.map((d) => d.text)).toEqual(["Subir o orçamento de conteúdo."]);
      expect(seen.tasks.map((t) => t.title)).toEqual(["Enviar fotos do espaço"]);
    }
    const agencySeen = (await loadMeetings(appDb, admin)).find((m) => m.id === id)!;
    expect(agencySeen.tasks.map((t) => t.title).sort()).toEqual(["Enviar fotos do espaço", "Nota interna da agência"]);
    expect(await types(w.ownerA.id)).toContain("MEETING_SHARED");
    expect(await types(w.collabA.id)).toContain("MEETING_SHARED");
    expect(await types(w.admin.id)).not.toContain("MEETING_SHARED");
    expect(await seenBy(await ctxOf(w.ownerB.id, w.clientB))).not.toContain(id); // outro cliente
  });

  it("tarefa da agencia e decisao nao vazam por SQL direto; reuniao cancelada some para o cliente", async () => {
    const tasks = await withTenant(appDb, owner, (s) => s.tx.meetingTask.findMany({ where: { meetingId: id } }));
    expect(tasks.map((t) => t.ownerSide)).toEqual(["CLIENTE"]);
    const other = (await mk(admin, { title: "Será cancelada" })).id;
    await setMeetingVisibility(appDb, admin, other, "COMPARTILHADO");
    expect(await seenBy(owner)).toContain(other); // agendada e compartilhada: o cliente ve data e pauta
    await setMeetingStatus(appDb, admin, other, { to: "CANCELADA" });
    expect(await seenBy(owner)).not.toContain(other);
    await expect(setMeetingVisibility(appDb, admin, other, "INTERNO")).resolves.toBeTruthy(); // descompartilhar cancelada pode
    await expect(addTask(appDb, admin, other, { title: "x", ownerSide: "CLIENTE" })).rejects.toMatchObject({ code: "CANCELLED" });
  });

  it("proxima reuniao: so a agendada que ainda vai acontecer; o cliente so recebe a compartilhada", async () => {
    const future = (await mk(admin, { title: "Futura interna", date: "2999-01-01" })).id;
    expect((await loadNextMeeting(appDb, admin))?.id).toBe(future);
    expect(await loadNextMeeting(appDb, owner)).toBeNull();
    await setMeetingVisibility(appDb, admin, future, "COMPARTILHADO");
    expect((await loadNextMeeting(appDb, owner))?.id).toBe(future);
    expect((await loadNextMeeting(appDb, owner, new Date("3000-01-01T00:00:00Z")))).toBeNull();
  });
});

describe("ata, decisoes, tarefas e congelamento", () => {
  it("ata e decisao so depois de realizada; realizar so depois do horario; realizada e final", async () => {
    const id = (await mk(admin)).id;
    await expect(saveMinutes(appDb, admin, id, "x")).rejects.toMatchObject({ code: "MINUTES_ONLY_WHEN_HELD" });
    await expect(addDecision(appDb, admin, id, "x")).rejects.toMatchObject({ code: "DECISION_ONLY_WHEN_HELD" });
    await expect(setMeetingStatus(appDb, admin, id, { to: "CANCELADA", minutes: "x" })).rejects.toMatchObject({ code: "MINUTES_ONLY_WHEN_HELD" });
    const future = (await mk(admin, { date: "2999-01-01" })).id;
    await expect(setMeetingStatus(appDb, admin, future, { to: "REALIZADA" })).rejects.toMatchObject({ code: "NOT_STARTED" });
    await setMeetingStatus(appDb, admin, id, { to: "REALIZADA" });
    await expect(setMeetingStatus(appDb, admin, id, { to: "AGENDADA" })).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
    await saveMinutes(appDb, admin, id, "Ata depois.");
    await addDecision(appDb, admin, id, "Decisão A.");
    await expect(addDecision(appDb, admin, id, "  ")).rejects.toMatchObject({ code: "TEXT_REQUIRED" });
  });

  it("realizada e compartilhada nao se edita nem recebe ata ou decisao; deixar de compartilhar permite corrigir; tarefa segue livre", async () => {
    const id = (await mk(admin)).id;
    await setMeetingStatus(appDb, admin, id, { to: "REALIZADA", minutes: "Ata." });
    await setMeetingVisibility(appDb, admin, id, "COMPARTILHADO");
    await expect(editMeeting(appDb, admin, id, { ...base, title: "novo", minutes: "Ata." })).rejects.toBeInstanceOf(ConflictError);
    await expect(saveMinutes(appDb, admin, id, "mudou")).rejects.toBeInstanceOf(ConflictError);
    await expect(addDecision(appDb, admin, id, "nova")).rejects.toBeInstanceOf(ConflictError);
    await expect(ownerDb.meeting.update({ where: { id }, data: { minutes: "mudou por baixo" } })).rejects.toThrow(); // gatilho, ate para o dono do banco
    const t = await addTask(appDb, admin, id, { title: "Tarefa depois", ownerSide: "CLIENTE" });
    await updateTask(appDb, admin, id, t.id, { status: "CONCLUIDA" });
    await setMeetingVisibility(appDb, admin, id, "INTERNO");
    await editMeeting(appDb, admin, id, { ...base, title: "Corrigida", minutes: "Ata corrigida." });
    expect((await loadMeetings(appDb, admin)).find((m) => m.id === id)).toMatchObject({ title: "Corrigida", minutes: "Ata corrigida." });
  });

  it("tarefa: concluir e reabrir; prazo muda; titulo e responsavel nao mudam nem por SQL direto; id de outra reuniao e 404", async () => {
    const id = (await mk(admin)).id;
    const other = (await mk(admin)).id;
    const t = await addTask(appDb, admin, id, { title: "Enviar briefing", ownerSide: "CLIENTE", dueOn: "2026-11-30" });
    await updateTask(appDb, admin, id, t.id, { status: "CONCLUIDA" });
    let row = (await loadMeetings(appDb, admin)).find((m) => m.id === id)!.tasks[0];
    expect(row.status).toBe("CONCLUIDA");
    await updateTask(appDb, admin, id, t.id, { status: "ABERTA", setDue: true, dueOn: null });
    row = (await loadMeetings(appDb, admin)).find((m) => m.id === id)!.tasks[0];
    expect(row).toMatchObject({ status: "ABERTA", dueOn: null });
    await expect(updateTask(appDb, admin, other, t.id, { status: "CONCLUIDA" })).rejects.toMatchObject({ status: 404 });
    await expect(updateTask(appDb, owner, id, t.id, { status: "CONCLUIDA" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(ownerDb.meetingTask.update({ where: { id: t.id }, data: { title: "mudou" } })).rejects.toThrow();
    await expect(ownerDb.meetingTask.update({ where: { id: t.id }, data: { ownerSide: "AGENCIA" } })).rejects.toThrow();
    await expect(addTask(appDb, admin, id, { title: "", ownerSide: "AGENCIA" })).rejects.toMatchObject({ code: "TITLE_REQUIRED" });
    await expect(addTask(appDb, admin, id, { title: "x", ownerSide: "AGENCIA", dueOn: "2026-02-31" })).rejects.toMatchObject({ code: "INVALID_DATE" });
  });
});

describe("isolamento e dono do banco", () => {
  it("reuniao de outro cliente nao e alcancada por id (404) e o app nao apaga nada", async () => {
    const idB = (await mk(adminB)).id;
    await expect(setMeetingStatus(appDb, admin, idB, { to: "CANCELADA" })).rejects.toMatchObject({ status: 404 });
    await expect(addTask(appDb, admin, idB, { title: "x", ownerSide: "AGENCIA" })).rejects.toMatchObject({ status: 404 });
    for (const t of ["meetings", "meeting_decisions", "meeting_tasks"]) {
      await expect(withTenant(appDb, admin, (s) => s.tx.$executeRawUnsafe(`DELETE FROM ${t} WHERE client_id = '${w.clientA}'`))).rejects.toThrow();
    }
  });

  it("realizada e FINAL no banco (nem por SQL direto volta); decisao nao se altera; STAFF nao compartilha nem por SQL direto", async () => {
    const id = (await mk(admin)).id;
    await setMeetingStatus(appDb, admin, id, { to: "REALIZADA" });
    await expect(ownerDb.meeting.update({ where: { id }, data: { status: "AGENDADA", heldAt: null } })).rejects.toThrow();
    await expect(ownerDb.meeting.update({ where: { id }, data: { status: "CANCELADA", heldAt: null } })).rejects.toThrow();
    const d = await addDecision(appDb, admin, id, "Decisão firme.");
    await expect(withTenant(appDb, admin, (s) => s.tx.$executeRawUnsafe(`UPDATE meeting_decisions SET text = 'mudou2' WHERE id = '${d.id}'`))).rejects.toThrow();
    const cancelled = (await mk(admin)).id;
    await setMeetingStatus(appDb, admin, cancelled, { to: "CANCELADA" });
    await expect(ownerDb.$executeRawUnsafe(`INSERT INTO meeting_tasks (client_id, meeting_id, title, owner_side, created_by_id, updated_by_id) VALUES ('${w.clientA}', '${cancelled}', 'x', 'CLIENTE', '${w.admin.id}', '${w.admin.id}')`)).rejects.toThrow(); // tarefa em reuniao cancelada (gatilho)
    const open = (await mk(admin)).id;
    await expect(withTenant(appDb, staff, (s) => s.tx.meeting.update({ where: { id: open }, data: { visibility: "COMPARTILHADO" } }))).rejects.toThrow();
    await expect(ownerDb.$executeRawUnsafe(`INSERT INTO meeting_decisions (client_id, meeting_id, text, created_by_id) VALUES ('${w.clientA}', '${open}', 'x', '${w.admin.id}')`)).rejects.toThrow(); // decisao em reuniao agendada
  });
});
