import { CalendarClock, Search } from "lucide-react";
import type { Metadata } from "next";
import { ListToolbar, keptParams } from "@/components/app/list-toolbar";
import { Pagination } from "@/components/app/pagination";
import { LIST_PAGE_SIZE, gridClass, matchesText, parseListParams, slicePage } from "@/lib/list-view";
import { inPeriod } from "@/lib/period";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { NoActiveClient } from "@/components/app/portal-gate";
import { EmptyState } from "@/components/app/states";
import { MeetingCard } from "@/components/fase4/meeting-card";
import { todayIsoIn } from "@/lib/labels";
import { getDb } from "@/server/db/client";
import { loadPortalScope, one, type SearchParams } from "@/server/page-data";
import { loadMeetings } from "@/server/services/meetings";

export const metadata: Metadata = { title: "Reuniões" };

const crumbs = [{ label: "Início", href: "/portal" }, { label: "Reuniões" }];

// Dono e colaborador veem so reuniao COMPARTILHADA e nao cancelada, as decisoes dela e as tarefas do lado CLIENTE (a RLS entrega so isso).
export default async function PortalMeetingsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const list = parseListParams((k) => one(params, k));
  const loaded = await guarded("/portal", async () => {
    const scope = await loadPortalScope();
    return { scope, items: scope.active ? await loadMeetings(getDb(), scope.active.ctx) : [] };
  });
  if (!loaded.ok) return loaded.view;
  const { scope, items } = loaded.data;
  if (!scope.active) return <NoActiveClient crumbs={crumbs} title="Reuniões" />;
  const now = new Date();
  const today = todayIsoIn(scope.active.timezone, now);
  const filtered = items.filter((m) => inPeriod(list.period, m.localDate) && matchesText(list.q, m.title, m.agenda, m.minutes, ...m.participants));
  const next = filtered.filter((m) => m.status === "AGENDADA" && new Date(m.startsAt) >= now).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  // Uma pagina so conta as proximas e as anteriores juntas, com as proximas primeiro.
  const paged = slicePage([...next, ...filtered.filter((m) => !next.includes(m))], list.page, LIST_PAGE_SIZE);
  const upcoming = paged.items.filter((m) => next.includes(m));
  const past = paged.items.filter((m) => !next.includes(m));
  return (
    <>
      <PageHeader crumbs={crumbs} title="Reuniões" description={scope.active.name} />
      {items.length > 0 ? <ListToolbar basePath="/portal/meetings" list={list} today={today} /> : null}
      {items.length > 0 && filtered.length === 0 ? (
        <EmptyState icon={Search} title="Nada encontrado" description="Nada corresponde à busca ou ao período escolhido." />
      ) : items.length === 0 ? (
        <EmptyState icon={CalendarClock} title="Nenhuma reunião compartilhada" description="Quando a agência compartilhar uma reunião, ela aparece aqui, com a pauta, a ata, as decisões e as suas tarefas." />
      ) : (
        <div className="flex flex-col gap-8">
          {upcoming.length > 0 ? (
            <section aria-labelledby="mt-next">
              <h2 id="mt-next" className="mb-3 text-lg font-semibold">Próximas reuniões</h2>
              <div className={gridClass(list.view)}>
                {upcoming.map((m) => <MeetingCard key={m.id} m={m} agency={false} today={today} />)}
              </div>
            </section>
          ) : null}
          {past.length > 0 ? (
            <section aria-labelledby="mt-past">
              <h2 id="mt-past" className="mb-3 text-lg font-semibold">Reuniões anteriores</h2>
              <div className={gridClass(list.view)}>
                {past.map((m) => <MeetingCard key={m.id} m={m} agency={false} today={today} />)}
              </div>
            </section>
          ) : null}
          <Pagination basePath="/portal/meetings" page={paged.page} pageSize={LIST_PAGE_SIZE} total={paged.total} q={list.q} params={keptParams(list)} />
        </div>
      )}
    </>
  );
}
