import { CalendarClock, Search } from "lucide-react";
import type { Metadata } from "next";
import { ListToolbar, keptParams } from "@/components/app/list-toolbar";
import { Pagination } from "@/components/app/pagination";
import { LIST_PAGE_SIZE, gridClass, matchesText, parseListParams, slicePage } from "@/lib/list-view";
import { inPeriod } from "@/lib/period";
import { ClientScopeBar, NoClientSelected } from "@/components/app/client-scope-bar";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { PurgeDialog } from "@/components/app/purge-dialog";
import { EmptyState } from "@/components/app/states";
import { MeetingCard } from "@/components/fase4/meeting-card";
import { AddDecisionDialog, AddTaskDialog, ChangeMeetingStatusDialog, EditMeetingDialog, MeetingShareButton, MinutesDialog, NewMeetingDialog } from "@/components/fase4/meeting-forms";
import { todayIsoIn } from "@/lib/labels";
import { can } from "@/server/authorization/permissions";
import { getDb } from "@/server/db/client";
import { isMeetingFrozen } from "@/server/domain/meeting-state";
import { loadAdminScope, one, type SearchParams } from "@/server/page-data";
import { loadMeetings } from "@/server/services/meetings";

export const metadata: Metadata = { title: "Reuniões" };

export default async function AdminMeetingsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const list = parseListParams((k) => one(params, k));
  const loaded = await guarded("/admin", async () => {
    const scope = await loadAdminScope(params);
    if (!scope.selected) return { scope, items: null, canWrite: false, canShare: false };
    const ctx = scope.selected.ctx;
    return { scope, items: await loadMeetings(getDb(), ctx), canWrite: can(ctx, "meeting:write"), canShare: can(ctx, "meeting:share") };
  });
  if (!loaded.ok) return loaded.view;
  const { scope, items, canWrite, canShare } = loaded.data;
  const sel = scope.selected;
  const isAdmin = scope.actor.role === "ADMIN";
  const crumbs = [{ label: "Painel", href: "/admin" }, { label: "Reuniões" }];
  if (!sel || !items) {
    return (
      <>
        <PageHeader crumbs={crumbs} title="Reuniões" description="Agenda, ata, decisões e tarefas combinadas com o cliente." />
        <ClientScopeBar action="/admin/meetings" clients={scope.clients} />
        <NoClientSelected />
      </>
    );
  }
  const today = todayIsoIn(sel.timezone, new Date());
  const filtered = items.filter((m) => inPeriod(list.period, m.localDate) && matchesText(list.q, m.title, m.agenda, m.minutes, ...m.participants));
  const paged = slicePage(filtered, list.page, LIST_PAGE_SIZE);
  return (
    <>
      <PageHeader crumbs={crumbs} title="Reuniões" description={sel.name} actions={canWrite ? <NewMeetingDialog clientId={sel.id} timezone={sel.timezone} /> : undefined} />
      <ClientScopeBar action="/admin/meetings" clients={scope.clients} selectedId={sel.id} />
      {items.length > 0 ? <ListToolbar basePath="/admin/meetings" list={list} clientId={sel.id} today={today} /> : null}
      {items.length > 0 && filtered.length === 0 ? (
        <EmptyState icon={Search} title="Nada encontrado" description="Nada corresponde à busca ou ao período escolhido." />
      ) : items.length === 0 ? (
        <EmptyState icon={CalendarClock} title="Nenhuma reunião registrada" description="Agende a reunião, registre a ata, as decisões e as tarefas. O cliente só vê o que o administrador compartilhar." />
      ) : (
        <>
        <div className={gridClass(list.view)}>
          {paged.items.map((m) => (
            <MeetingCard
              key={m.id}
              m={m}
              agency
              clientId={sel.id}
              canWrite={canWrite}
              today={today}
              actions={
                canWrite ? (
                  <>
                    {isMeetingFrozen(m) ? null : <EditMeetingDialog clientId={sel.id} m={m} />}
                    <ChangeMeetingStatusDialog clientId={sel.id} id={m.id} title={m.title} status={m.status} />
                    {m.status === "REALIZADA" && !isMeetingFrozen(m) ? <MinutesDialog clientId={sel.id} id={m.id} title={m.title} minutes={m.minutes} /> : null}
                    {m.status === "REALIZADA" && !isMeetingFrozen(m) ? <AddDecisionDialog clientId={sel.id} id={m.id} title={m.title} /> : null}
                    {m.status !== "CANCELADA" ? <AddTaskDialog clientId={sel.id} id={m.id} title={m.title} /> : null}
                    {canShare && m.status !== "CANCELADA" ? <MeetingShareButton clientId={sel.id} id={m.id} title={m.title} visibility={m.visibility} /> : null}
                    {isAdmin ? <PurgeDialog target={{ kind: "item", item: "meeting", clientId: sel.id, id: m.id }} label={`Excluir a reunião ${m.title}`} /> : null}
                  </>
                ) : null
              }
            />
          ))}
        </div>
        <Pagination basePath="/admin/meetings" page={paged.page} pageSize={LIST_PAGE_SIZE} total={paged.total} q={list.q} params={keptParams(list, sel.id)} />
        </>
      )}
    </>
  );
}
