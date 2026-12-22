import type { TenantContext } from "@/server/authorization/context";
import { assertCan } from "@/server/authorization/permissions";
import type { Db } from "@/server/db/client";
import { withTenant, type Tx } from "@/server/db/scope";
import { canMoveMeeting, instantToZoned, isMeetingFrozen, zonedToInstant, type MeetingStatus, type MeetingVisibility, type TaskSide, type TaskStatus } from "@/server/domain/meeting-state";
import { ConflictError, DomainRuleError, NotFoundError } from "@/server/errors";
import { recordAudit } from "@/server/repositories/audit";
import { requireHttpsLink } from "@/server/services/contracts";
import { day } from "@/server/services/metrics";
import { notify } from "@/server/services/notifications";

// Reunioes (spec 0005, P4, D-0030). A agencia agenda e registra (ADMIN e STAFF atribuido); so o ADMIN compartilha; o cliente le
// so a reuniao COMPARTILHADA e nao cancelada, as decisoes dela e as tarefas do lado CLIENTE (RLS). Ata e decisoes so existem
// depois de realizada. Realizada e compartilhada fica congelada. Hora e sempre guardada com o fuso da reuniao.

const iso = (d: Date) => d.toISOString().slice(0, 10);
const clean = (v: string | null | undefined, max: number, label: string): string | null => {
  const t = v?.trim() || null;
  if (t && t.length > max) throw new DomainRuleError("TOO_LONG", `${label} pode ter até ${max} caracteres.`);
  return t;
};

export interface MeetingInput {
  title: string;
  date: string;
  time: string;
  timezone: string;
  durationMinutes?: number | null;
  link?: string | null;
  agenda?: string | null;
  participants?: string[];
  materialLinks?: string[];
}

function parseInput(input: MeetingInput) {
  const title = clean(input.title, 160, "O título");
  if (!title) throw new DomainRuleError("TITLE_REQUIRED", "Informe o título da reunião.");
  day(input.date); // lanca INVALID_DATE se nao existir no calendario
  const startsAt = zonedToInstant(input.date, input.time, input.timezone.trim());
  if (!startsAt) throw new DomainRuleError("INVALID_TIME", "Informe uma hora válida (HH:MM) e um fuso horário válido.");
  const link = requireHttpsLink(input.link, "O link da reunião");
  const agenda = clean(input.agenda, 3000, "A pauta");
  const names = [...new Set((input.participants ?? []).map((p) => p.trim()).filter(Boolean))];
  if (names.length > 20) throw new DomainRuleError("TOO_MANY", "No máximo 20 participantes.");
  if (names.some((n) => n.length > 120)) throw new DomainRuleError("TOO_LONG", "Cada nome pode ter até 120 caracteres.");
  const duration = input.durationMinutes ?? null;
  if (duration !== null && (!Number.isInteger(duration) || duration < 5 || duration > 720)) throw new DomainRuleError("INVALID_DURATION", "A duração deve ficar entre 5 e 720 minutos.");
  const materialLinks = [...new Set((input.materialLinks ?? []).map((l) => requireHttpsLink(l, "O link de material")).filter((l): l is string => l !== null))];
  if (materialLinks.length > 10) throw new DomainRuleError("TOO_MANY", "No máximo 10 links de materiais.");
  return { title, startsAt, timezone: input.timezone.trim(), link, agenda, participants: names, materialLinks, durationMinutes: duration };
}

export async function createMeeting(db: Db, ctx: TenantContext, input: MeetingInput) {
  assertCan(ctx, "meeting:write");
  const v = parseInput(input);
  return withTenant(db, ctx, async (s) => {
    const m = await s.tx.meeting.create({ data: { clientId: ctx.clientId, ...v, createdById: ctx.userId, updatedById: ctx.userId } });
    await recordAudit(s, { action: "meeting.created", entityType: "meeting", entityId: m.id });
    return { id: m.id };
  });
}

type Scope = { tx: Tx; ctx: TenantContext };
async function load(s: Scope, id: string) {
  const m = await s.tx.meeting.findFirst({ where: { id, clientId: s.ctx.clientId } });
  if (!m) throw new NotFoundError();
  return m;
}
const frozenError = () => new ConflictError("FROZEN", "Esta reunião está realizada e compartilhada com o cliente. Deixe de compartilhar para corrigir.");

/** Edita agenda e dados. Realizada e compartilhada nao se edita. A ata so existe depois de realizada. */
export async function editMeeting(db: Db, ctx: TenantContext, id: string, input: MeetingInput & { minutes?: string | null }) {
  assertCan(ctx, "meeting:write");
  const v = parseInput(input);
  const minutes = clean(input.minutes, 6000, "A ata");
  return withTenant(db, ctx, async (s) => {
    const cur = await load(s, id);
    if (isMeetingFrozen({ status: cur.status as MeetingStatus, visibility: cur.visibility as MeetingVisibility })) throw frozenError();
    if (minutes && cur.status !== "REALIZADA") throw new DomainRuleError("MINUTES_ONLY_WHEN_HELD", "A ata só existe depois que a reunião for realizada.");
    await s.tx.meeting.update({ where: { id }, data: { ...v, minutes: cur.status === "REALIZADA" ? minutes : null, updatedById: ctx.userId, updatedAt: new Date() } });
    await recordAudit(s, { action: "meeting.edited", entityType: "meeting", entityId: id });
    return { ok: true as const };
  });
}

async function maybeNotify(s: Scope, m: { id: string; title: string; status: string; visibility: string }) {
  if (m.visibility === "COMPARTILHADO" && m.status !== "CANCELADA") {
    await notify(s.tx, { clientId: s.ctx.clientId, audience: "CLIENT_ALL", type: "MEETING_SHARED", target: { kind: "meeting", id: m.id }, detail: m.title });
  }
}

/** Troca o status pela maquina. Realizar (so depois do horario) pode trazer a ata. Cancelar e reabrir ficam registrados. */
export async function setMeetingStatus(db: Db, ctx: TenantContext, id: string, input: { to: MeetingStatus; minutes?: string | null }, now: Date = new Date()) {
  assertCan(ctx, "meeting:write");
  const minutes = clean(input.minutes, 6000, "A ata");
  return withTenant(db, ctx, async (s) => {
    const cur = await load(s, id);
    if (!canMoveMeeting(cur.status as MeetingStatus, input.to)) throw new ConflictError("INVALID_TRANSITION", "Essa mudança de situação não é permitida.");
    if (minutes && input.to !== "REALIZADA") throw new DomainRuleError("MINUTES_ONLY_WHEN_HELD", "A ata só existe ao marcar a reunião como realizada.");
    const held = input.to === "REALIZADA";
    if (held && cur.startsAt.getTime() > now.getTime()) throw new DomainRuleError("NOT_STARTED", "A reunião ainda não aconteceu. Marque como realizada depois do horário.");
    const updated = await s.tx.meeting.update({
      where: { id },
      data: { status: input.to, heldAt: held ? now : null, minutes: held ? minutes : null, updatedById: ctx.userId, updatedAt: now },
    });
    await recordAudit(s, { action: "meeting.status_changed", entityType: "meeting", entityId: id, diff: { from: cur.status, to: input.to } });
    if (held) await maybeNotify(s, updated);
    return { status: updated.status };
  });
}

/** Ata isolada: so em reuniao realizada e ainda nao congelada. */
export async function saveMinutes(db: Db, ctx: TenantContext, id: string, minutesRaw: string | null) {
  assertCan(ctx, "meeting:write");
  const minutes = clean(minutesRaw, 6000, "A ata");
  return withTenant(db, ctx, async (s) => {
    const cur = await load(s, id);
    if (cur.status !== "REALIZADA") throw new DomainRuleError("MINUTES_ONLY_WHEN_HELD", "A ata só existe depois que a reunião for realizada.");
    if (isMeetingFrozen({ status: cur.status as MeetingStatus, visibility: cur.visibility as MeetingVisibility })) throw frozenError();
    await s.tx.meeting.update({ where: { id }, data: { minutes, updatedById: ctx.userId, updatedAt: new Date() } });
    await recordAudit(s, { action: "meeting.minutes_saved", entityType: "meeting", entityId: id });
    return { ok: true as const };
  });
}

/** So o ADMIN. Compartilhar reuniao agendada e permitido (o cliente ve a data e a pauta); cancelada nao se compartilha. */
export async function setMeetingVisibility(db: Db, ctx: TenantContext, id: string, visibility: MeetingVisibility) {
  assertCan(ctx, "meeting:share");
  return withTenant(db, ctx, async (s) => {
    const cur = await load(s, id);
    if (cur.status === "CANCELADA" && visibility === "COMPARTILHADO") throw new ConflictError("CANCELLED", "Reunião cancelada não é compartilhada.");
    if (cur.visibility === visibility) return { visibility };
    const updated = await s.tx.meeting.update({ where: { id }, data: { visibility, updatedById: ctx.userId, updatedAt: new Date() } });
    await recordAudit(s, { action: visibility === "COMPARTILHADO" ? "meeting.shared" : "meeting.unshared", entityType: "meeting", entityId: id });
    await maybeNotify(s, updated);
    return { visibility };
  });
}

export async function addDecision(db: Db, ctx: TenantContext, id: string, textRaw: string) {
  assertCan(ctx, "meeting:write");
  const text = clean(textRaw, 600, "A decisão");
  if (!text) throw new DomainRuleError("TEXT_REQUIRED", "Informe a decisão.");
  return withTenant(db, ctx, async (s) => {
    const cur = await load(s, id);
    if (cur.status !== "REALIZADA") throw new DomainRuleError("DECISION_ONLY_WHEN_HELD", "Decisões só entram em reunião realizada.");
    if (isMeetingFrozen({ status: cur.status as MeetingStatus, visibility: cur.visibility as MeetingVisibility })) throw frozenError();
    const d = await s.tx.meetingDecision.create({ data: { clientId: ctx.clientId, meetingId: id, text, createdById: ctx.userId } });
    await recordAudit(s, { action: "meeting.decision_added", entityType: "meeting", entityId: id });
    return { id: d.id };
  });
}

export async function addTask(db: Db, ctx: TenantContext, id: string, input: { title: string; ownerSide: TaskSide; ownerName?: string | null; dueOn?: string | null }) {
  assertCan(ctx, "meeting:write");
  const title = clean(input.title, 200, "A tarefa");
  if (!title) throw new DomainRuleError("TITLE_REQUIRED", "Informe a tarefa.");
  const ownerName = clean(input.ownerName, 120, "O nome do responsável");
  const dueOn = input.dueOn ? day(input.dueOn) : null;
  return withTenant(db, ctx, async (s) => {
    const cur = await load(s, id);
    if (cur.status === "CANCELADA") throw new ConflictError("CANCELLED", "Reunião cancelada não recebe tarefa.");
    const t = await s.tx.meetingTask.create({ data: { clientId: ctx.clientId, meetingId: id, title, ownerSide: input.ownerSide, ownerName, dueOn, createdById: ctx.userId, updatedById: ctx.userId } });
    await recordAudit(s, { action: "meeting.task_added", entityType: "meeting", entityId: id, diff: { side: input.ownerSide } });
    return { id: t.id };
  });
}

/** Conclui/reabre a tarefa e/ou muda o prazo. So a agencia (o cliente ve as dele, mas nao as altera nesta entrega). */
export async function updateTask(db: Db, ctx: TenantContext, meetingId: string, taskId: string, input: { status?: TaskStatus; dueOn?: string | null; setDue?: boolean }) {
  assertCan(ctx, "meeting:write");
  return withTenant(db, ctx, async (s) => {
    const t = await s.tx.meetingTask.findFirst({ where: { id: taskId, meetingId, clientId: ctx.clientId } });
    if (!t) throw new NotFoundError();
    const data: { status?: string; completedAt?: Date | null; dueOn?: Date | null; updatedById: string; updatedAt: Date } = { updatedById: ctx.userId, updatedAt: new Date() };
    if (input.status && input.status !== t.status) {
      data.status = input.status;
      data.completedAt = input.status === "CONCLUIDA" ? new Date() : null;
    }
    if (input.setDue) data.dueOn = input.dueOn ? day(input.dueOn) : null;
    await s.tx.meetingTask.update({ where: { id: taskId }, data });
    await recordAudit(s, { action: "meeting.task_updated", entityType: "meeting", entityId: meetingId, diff: { status: input.status ?? null } });
    return { ok: true as const };
  });
}

export interface MeetingDto {
  id: string;
  title: string;
  startsAt: string;
  timezone: string;
  localDate: string;
  localTime: string;
  durationMinutes: number | null;
  link: string | null;
  agenda: string | null;
  minutes: string | null;
  participants: string[];
  materialLinks: string[];
  status: MeetingStatus;
  visibility: MeetingVisibility;
  decisions: { id: string; text: string }[];
  tasks: { id: string; title: string; ownerSide: TaskSide; ownerName: string | null; dueOn: string | null; status: TaskStatus }[];
}

function toDto(r: Awaited<ReturnType<typeof fetchRows>>[number]): MeetingDto {
  const z = instantToZoned(r.startsAt, r.timezone);
  return {
    id: r.id,
    title: r.title,
    startsAt: r.startsAt.toISOString(),
    timezone: r.timezone,
    localDate: z.date,
    localTime: z.time,
    durationMinutes: r.durationMinutes,
    link: r.link,
    agenda: r.agenda,
    minutes: r.minutes,
    participants: r.participants,
    materialLinks: r.materialLinks,
    status: r.status as MeetingStatus,
    visibility: r.visibility as MeetingVisibility,
    decisions: r.decisions.map((d) => ({ id: d.id, text: d.text })),
    tasks: r.tasks.map((t) => ({ id: t.id, title: t.title, ownerSide: t.ownerSide as TaskSide, ownerName: t.ownerName, dueOn: t.dueOn ? iso(t.dueOn) : null, status: t.status as TaskStatus })),
  };
}

const fetchRows = (s: Scope) =>
  s.tx.meeting.findMany({
    where: { clientId: s.ctx.clientId },
    orderBy: [{ startsAt: "desc" }],
    take: 300,
    include: { decisions: { orderBy: { createdAt: "asc" } }, tasks: { orderBy: [{ status: "asc" }, { dueOn: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }] } },
  });

/** Agencia: todas. Cliente: a RLS entrega so as compartilhadas e nao canceladas, com as decisoes e as tarefas do lado CLIENTE. */
export async function loadMeetings(db: Db, ctx: TenantContext): Promise<MeetingDto[]> {
  assertCan(ctx, "meeting:read");
  return withTenant(db, ctx, async (s) => (await fetchRows(s)).map(toDto));
}

/** "Proxima reuniao" para o painel: a primeira agendada que ainda vai acontecer (o cliente so recebe as compartilhadas). */
export async function loadNextMeeting(db: Db, ctx: TenantContext, now: Date = new Date()): Promise<MeetingDto | null> {
  assertCan(ctx, "meeting:read");
  return withTenant(db, ctx, async (s) => {
    const r = await s.tx.meeting.findFirst({
      where: { clientId: ctx.clientId, status: "AGENDADA", startsAt: { gte: now } },
      orderBy: { startsAt: "asc" },
      include: { decisions: true, tasks: true },
    });
    return r ? toDto(r) : null;
  });
}
