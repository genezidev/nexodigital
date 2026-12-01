import "server-only";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { meetingBody, meetingDecisionBody, meetingEditBody, meetingStatusBody, meetingTaskBody, meetingTaskUpdateBody, meetingVisibilityBody } from "@/lib/schemas-meetings";
import { getDb } from "@/server/db/client";
import type { Authorized } from "@/server/http/api";
import { limitMutation, uuid } from "@/server/http/api";
import { parseBody } from "@/server/http/handler";
import { json } from "@/server/http/respond";
import { addDecision, addTask, createMeeting, editMeeting, saveMinutes, setMeetingStatus, setMeetingVisibility, updateTask } from "@/server/services/meetings";

// Reunioes (spec 0005, P4): so a agencia escreve (o portal le pelas paginas do servidor). O servico confere o papel (meeting:*) e a
// RLS repete: o cliente so recebe reuniao compartilhada e nao cancelada, e so as tarefas do lado dele.

const minutesBody = z.strictObject({ minutes: z.string().trim().max(6000).nullish() });

export async function postMeeting(a: Authorized, req: NextRequest, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  return json(await createMeeting(getDb(), a.ctx, await parseBody(req, meetingBody)), 201, requestId);
}
export async function patchMeeting(a: Authorized, req: NextRequest, id: string, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  return json(await editMeeting(getDb(), a.ctx, uuid(id), await parseBody(req, meetingEditBody)), 200, requestId);
}
export async function postMeetingStatus(a: Authorized, req: NextRequest, id: string, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  return json(await setMeetingStatus(getDb(), a.ctx, uuid(id), await parseBody(req, meetingStatusBody)), 200, requestId);
}
export async function postMeetingVisibility(a: Authorized, req: NextRequest, id: string, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  const { visibility } = await parseBody(req, meetingVisibilityBody);
  return json(await setMeetingVisibility(getDb(), a.ctx, uuid(id), visibility), 200, requestId);
}
export async function postMeetingMinutes(a: Authorized, req: NextRequest, id: string, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  const { minutes } = await parseBody(req, minutesBody);
  return json(await saveMinutes(getDb(), a.ctx, uuid(id), minutes ?? null), 200, requestId);
}
export async function postMeetingDecision(a: Authorized, req: NextRequest, id: string, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  const { text } = await parseBody(req, meetingDecisionBody);
  return json(await addDecision(getDb(), a.ctx, uuid(id), text), 201, requestId);
}
export async function postMeetingTask(a: Authorized, req: NextRequest, id: string, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  return json(await addTask(getDb(), a.ctx, uuid(id), await parseBody(req, meetingTaskBody)), 201, requestId);
}
export async function patchMeetingTask(a: Authorized, req: NextRequest, id: string, taskId: string, requestId: string) {
  await limitMutation("finance", a.ctx.userId);
  const body = await parseBody(req, meetingTaskUpdateBody);
  return json(await updateTask(getDb(), a.ctx, uuid(id), uuid(taskId), { status: body.status, dueOn: body.dueOn ?? null, setDue: "dueOn" in body }), 200, requestId);
}
