import { CalendarClock } from "lucide-react";
import type { Metadata } from "next";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { NoActiveClient } from "@/components/app/portal-gate";
import { EmptyState } from "@/components/app/states";
import { MeetingCard } from "@/components/fase4/meeting-card";
import { todayIsoIn } from "@/lib/labels";
import { getDb } from "@/server/db/client";
import { loadPortalScope } from "@/server/page-data";
import { loadMeetings } from "@/server/services/meetings";

export const metadata: Metadata = { title: "Reuniões" };

const crumbs = [{ label: "Início", href: "/portal" }, { label: "Reuniões" }];

// Dono e colaborador veem so reuniao COMPARTILHADA e nao cancelada, as decisoes dela e as tarefas do lado CLIENTE (a RLS entrega so isso).
export default async function PortalMeetingsPage() {
  const loaded = await guarded("/portal", async () => {
    const scope = await loadPortalScope();
    return { scope, items: scope.active ? await loadMeetings(getDb(), scope.active.ctx) : [] };
  });
  if (!loaded.ok) return loaded.view;
  const { scope, items } = loaded.data;
  if (!scope.active) return <NoActiveClient crumbs={crumbs} title="Reuniões" />;
  const now = new Date();
  const today = todayIsoIn(scope.active.timezone, now);
  const upcoming = items.filter((m) => m.status === "AGENDADA" && new Date(m.startsAt) >= now).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const past = items.filter((m) => !upcoming.includes(m));
  return (
    <>
      <PageHeader crumbs={crumbs} title="Reuniões" description={scope.active.name} />
      {items.length === 0 ? (
        <EmptyState icon={CalendarClock} title="Nenhuma reunião compartilhada" description="Quando a agência compartilhar uma reunião, ela aparece aqui, com a pauta, a ata, as decisões e as suas tarefas." />
      ) : (
        <div className="flex flex-col gap-8">
          {upcoming.length > 0 ? (
            <section aria-labelledby="mt-next">
              <h2 id="mt-next" className="mb-3 text-lg font-semibold">Próximas reuniões</h2>
              <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
                {upcoming.map((m) => <MeetingCard key={m.id} m={m} agency={false} today={today} />)}
              </div>
            </section>
          ) : null}
          {past.length > 0 ? (
            <section aria-labelledby="mt-past">
              <h2 id="mt-past" className="mb-3 text-lg font-semibold">Reuniões anteriores</h2>
              <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
                {past.map((m) => <MeetingCard key={m.id} m={m} agency={false} today={today} />)}
              </div>
            </section>
          ) : null}
        </div>
      )}
    </>
  );
}
