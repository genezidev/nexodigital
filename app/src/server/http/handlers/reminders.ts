import "server-only";
import type { NextRequest } from "next/server";
import { reminderBody } from "@/lib/schemas-reminders";
import { getDb } from "@/server/db/client";
import type { Authorized } from "@/server/http/api";
import { limitMutation, uuid } from "@/server/http/api";
import { parseBody } from "@/server/http/handler";
import { json } from "@/server/http/respond";
import { cancelReminder, createReminder } from "@/server/services/reminders";

// Lembretes (spec 0006): so a agencia escreve; o servico confere o papel (reminder:write) e a RLS repete.

export async function postReminder(a: Authorized, req: NextRequest, requestId: string) {
  await limitMutation("notification", a.ctx.userId);
  return json(await createReminder(getDb(), a.ctx, await parseBody(req, reminderBody)), 201, requestId);
}

export async function postReminderCancel(a: Authorized, reminderId: string, requestId: string) {
  await limitMutation("notification", a.ctx.userId);
  return json(await cancelReminder(getDb(), a.ctx, uuid(reminderId)), 200, requestId);
}
