import { BellRing, Search } from "lucide-react";
import type { Metadata } from "next";
import { ListToolbar, keptParams } from "@/components/app/list-toolbar";
import { Pagination } from "@/components/app/pagination";
import { LIST_PAGE_SIZE, gridClass, matchesText, parseListParams, slicePage } from "@/lib/list-view";
import { inPeriod } from "@/lib/period";
import { todayIsoIn } from "@/lib/labels";
import { ClientScopeBar, NoClientSelected } from "@/components/app/client-scope-bar";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { PurgeDialog } from "@/components/app/purge-dialog";
import { EmptyState } from "@/components/app/states";
import { ReminderDeliveries } from "@/components/fase4/reminder-deliveries";
import { CancelReminderButton, NewReminderDialog, SendReminderNowButton } from "@/components/fase4/reminder-forms";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { can } from "@/server/authorization/permissions";
import { getDb } from "@/server/db/client";
import { formatMeetingWhen } from "@/server/domain/meeting-state";
import { AUDIENCE_LABEL, REMINDER_STATUS_LABEL, REPEAT_LABEL, TARGET_LABEL, type ReminderAudience, type ReminderRepeat, type ReminderStatus, type ReminderTarget } from "@/server/domain/reminder-schedule";
import { loadAdminScope, one, type SearchParams } from "@/server/page-data";
import { listReminders, reminderDeliveries } from "@/server/services/reminders";

export const metadata: Metadata = { title: "Lembretes" };

const DESCRIPTION = "Avisos agendados para o cliente lembrar do que precisa fazer.";

export default async function AdminRemindersPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const list = parseListParams((k) => one(params, k));
  const loaded = await guarded("/admin", async () => {
    const scope = await loadAdminScope(params);
    if (!scope.selected) return { scope, items: null, deliveries: null, canWrite: false };
    const ctx = scope.selected.ctx;
    const items = await listReminders(getDb(), ctx);
    const deliveries = await reminderDeliveries(getDb(), ctx, items.filter((r) => r.lastSentAt).map((r) => r.id));
    return { scope, items, deliveries, canWrite: can(ctx, "reminder:write") };
  });
  if (!loaded.ok) return loaded.view;
  const { scope, items, deliveries, canWrite } = loaded.data;
  const sel = scope.selected;
  const isAdmin = scope.actor.role === "ADMIN";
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
  const filtered = items.filter((r) => {
    const when = r.nextRunAt ?? r.lastSentAt;
    return inPeriod(list.period, when ? todayIsoIn(r.timezone, when) : null) && matchesText(list.q, r.title, r.message);
  });
  const paged = slicePage(filtered, list.page, LIST_PAGE_SIZE);
  return (
    <>
      <PageHeader crumbs={crumbs} title="Lembretes" description={sel.name} actions={canWrite ? <NewReminderDialog clientId={sel.id} timezone={sel.timezone} /> : undefined} />
      <ClientScopeBar action="/admin/reminders" clients={scope.clients} selectedId={sel.id} />
      {items.length > 0 ? <ListToolbar basePath="/admin/reminders" list={list} clientId={sel.id} today={todayIsoIn(sel.timezone, new Date())} /> : null}
      {items.length > 0 && filtered.length === 0 ? (
        <EmptyState icon={Search} title="Nada encontrado" description="Nada corresponde à busca ou ao período escolhido." />
      ) : items.length === 0 ? (
        <EmptyState icon={BellRing} title="Nenhum lembrete agendado" description="Agende um aviso com data e hora. Ele chega no sino, por e-mail e no aparelho de quem ativou as notificações." />
      ) : (
        <>
        <ul className={gridClass(list.view)}>
          {paged.items.map((r) => (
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
                    <ReminderDeliveries
                      sentCount={r.sentCount}
                      sentAt={formatMeetingWhen(r.lastSentAt, r.timezone)}
                      recipients={r.lastRecipients ?? 0}
                      people={(deliveries?.get(r.id) ?? []).map((p) => ({ person: p.person, readAt: p.readAt ? formatMeetingWhen(p.readAt, r.timezone) : null, push: p.push }))}
                    />
                  ) : null}
                  {(canWrite && r.status === "AGENDADO") || isAdmin ? (
                    <div className="flex flex-wrap gap-2">
                      {canWrite && r.status === "AGENDADO" ? <SendReminderNowButton clientId={sel.id} id={r.id} title={r.title} repeats={r.repeat !== "NENHUMA"} /> : null}
                      {canWrite && r.status === "AGENDADO" ? <CancelReminderButton clientId={sel.id} id={r.id} title={r.title} /> : null}
                      {isAdmin ? <PurgeDialog target={{ kind: "item", item: "reminder", clientId: sel.id, id: r.id }} label={`Excluir o lembrete ${r.title}`} /> : null}
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
        <Pagination basePath="/admin/reminders" page={paged.page} pageSize={LIST_PAGE_SIZE} total={paged.total} q={list.q} params={keptParams(list, sel.id)} />
        </>
      )}
    </>
  );
}
