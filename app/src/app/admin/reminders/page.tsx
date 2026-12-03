import { BellRing } from "lucide-react";
import type { Metadata } from "next";
import { ClientScopeBar, NoClientSelected } from "@/components/app/client-scope-bar";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/states";
import { CancelReminderButton, NewReminderDialog } from "@/components/fase4/reminder-forms";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { can } from "@/server/authorization/permissions";
import { getDb } from "@/server/db/client";
import { formatMeetingWhen } from "@/server/domain/meeting-state";
import { AUDIENCE_LABEL, REMINDER_STATUS_LABEL, REPEAT_LABEL, TARGET_LABEL, type ReminderAudience, type ReminderRepeat, type ReminderStatus, type ReminderTarget } from "@/server/domain/reminder-schedule";
import { loadAdminScope, type SearchParams } from "@/server/page-data";
import { listReminders } from "@/server/services/reminders";

export const metadata: Metadata = { title: "Lembretes" };

const DESCRIPTION = "Avisos agendados para o cliente lembrar do que precisa fazer.";

export default async function AdminRemindersPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const loaded = await guarded("/admin", async () => {
    const scope = await loadAdminScope(await searchParams);
    if (!scope.selected) return { scope, items: null, canWrite: false };
    const ctx = scope.selected.ctx;
    return { scope, items: await listReminders(getDb(), ctx), canWrite: can(ctx, "reminder:write") };
  });
  if (!loaded.ok) return loaded.view;
  const { scope, items, canWrite } = loaded.data;
  const sel = scope.selected;
  const crumbs = [{ label: "Painel", href: "/admin" }, { label: "Lembretes" }];
  if (!sel || !items) {
    return (
      <>
        <PageHeader crumbs={crumbs} title="Lembretes" description={DESCRIPTION} />
        <ClientScopeBar action="/admin/reminders" clients={scope.clients} />
        <NoClientSelected />
      </>
    );
  }
  return (
    <>
      <PageHeader crumbs={crumbs} title="Lembretes" description={sel.name} actions={canWrite ? <NewReminderDialog clientId={sel.id} timezone={sel.timezone} /> : undefined} />
      <ClientScopeBar action="/admin/reminders" clients={scope.clients} selectedId={sel.id} />
      {items.length === 0 ? (
        <EmptyState icon={BellRing} title="Nenhum lembrete agendado" description="Agende um aviso com data e hora. Ele chega no sino, por e-mail e no aparelho de quem ativou as notificações." />
      ) : (
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-4">
          {items.map((r) => (
            <li key={r.id}>
              <Card data-testid="reminder">
                <CardHeader>
                  <CardTitle className="flex flex-wrap items-center gap-2 break-words">
                    {r.title}
                    <Badge variant={r.status === "AGENDADO" ? "default" : "secondary"}>{REMINDER_STATUS_LABEL[r.status as ReminderStatus]}</Badge>
                  </CardTitle>
                  {r.message ? <CardDescription className="break-words">{r.message}</CardDescription> : null}
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <dt className="text-muted-foreground">{r.nextRunAt ? "Próximo envio" : "Último envio"}</dt>
                      <dd className="font-medium">{r.nextRunAt ? formatMeetingWhen(r.nextRunAt, r.timezone) : r.lastSentAt ? formatMeetingWhen(r.lastSentAt, r.timezone) : "Não enviado"}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Repetição</dt>
                      <dd className="font-medium">{REPEAT_LABEL[r.repeat as ReminderRepeat]}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Quem recebe</dt>
                      <dd className="font-medium">{AUDIENCE_LABEL[r.audience as ReminderAudience]}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Abre</dt>
                      <dd className="font-medium">{TARGET_LABEL[r.target as ReminderTarget]}</dd>
                    </div>
                  </dl>
                  {r.lastSentAt ? (
                    <p className="text-sm text-muted-foreground">
                      Enviado {r.sentCount} {r.sentCount === 1 ? "vez" : "vezes"}; no último envio, {r.lastRecipients ?? 0} {r.lastRecipients === 1 ? "pessoa avisada" : "pessoas avisadas"}.
                    </p>
                  ) : null}
                  {canWrite && r.status === "AGENDADO" ? (
                    <div>
                      <CancelReminderButton clientId={sel.id} id={r.id} title={r.title} />
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
