import { cookies } from "next/headers";
import { CyclePicker } from "@/components/app/cycle-picker";
import { RememberCycle } from "@/components/app/remember-cycle";
import { ALL_CYCLES, NO_CYCLE, chooseCycle, cycleCookie, inCycle } from "@/lib/cycle-choice";
import { cycleLabel } from "@/lib/cycle-period";
import { todayIsoIn } from "@/lib/labels";
import { Sparkles } from "lucide-react";
import type { Metadata } from "next";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { NoActiveClient } from "@/components/app/portal-gate";
import { EmptyState } from "@/components/app/states";
import { ImprovementCard } from "@/components/fase4/improvement-card";
import { getDb } from "@/server/db/client";
import { CATEGORY_LABEL, type ImprovementCategory } from "@/server/domain/improvement-state";
import { cyclePortalOut } from "@/server/http/dto-fase2";
import { pageCyclesFor } from "@/server/services/queries";
import { loadPortalScope, one, type SearchParams } from "@/server/page-data";
import { loadImprovements } from "@/server/services/improvements";

export const metadata: Metadata = { title: "Melhorias" };

const crumbs = [{ label: "Início", href: "/portal" }, { label: "Melhorias" }];

// Dono e colaborador veem a melhoria COMPARTILHADA e nao cancelada (a RLS esconde o resto, inclusive evidencias das escondidas).
export default async function PortalImprovementsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const loaded = await guarded("/portal", async () => {
    const scope = await loadPortalScope();
    const active = scope.active;
    if (!active) return { scope, items: [], cycles: [], chosen: ALL_CYCLES, cookie: "" };
    const cycles = (await pageCyclesFor(getDb(), active.ctx, { page: 1, pageSize: 60, dir: "desc" })).items.map((c) => cyclePortalOut.parse(c));
    const cookie = cycleCookie("portal-melhorias", active.id);
    // O portal abre em "todos": o cliente escolhe o ciclo quando quiser.
    const chosen = chooseCycle(cycles, todayIsoIn(active.timezone, new Date()), one(await searchParams, "cycle") ?? (await cookies()).get(cookie)?.value ?? ALL_CYCLES, undefined, [NO_CYCLE]);
    return { scope, items: await loadImprovements(getDb(), active.ctx), cycles, chosen, cookie };
  });
  if (!loaded.ok) return loaded.view;
  const { scope, items, cycles, chosen, cookie } = loaded.data;
  if (!scope.active) return <NoActiveClient crumbs={crumbs} title="Melhorias" />;
  const shown = inCycle(items, cycles, chosen);
  const order: ImprovementCategory[] = ["CONTRATADO", "BONUS", "ADICIONAL"];
  return (
    <>
      <PageHeader crumbs={crumbs} title="Melhorias" description={scope.active.name} />
      {items.length > 0 ? (
        <>
          <RememberCycle cookie={cookie} value={chosen} />
          <CyclePicker basePath="/portal/improvements" value={chosen} options={[{ value: ALL_CYCLES, label: "Todos os ciclos" }, ...cycles.map((c) => ({ value: c.id, label: cycleLabel(c) }))]} />
        </>
      ) : null}
      {items.length > 0 && shown.length === 0 ? (
        <EmptyState icon={Sparkles} title="Nenhuma melhoria neste ciclo" description="Escolha outro ciclo acima." />
      ) : items.length === 0 ? (
        <EmptyState icon={Sparkles} title="Nenhuma melhoria compartilhada ainda" description="Quando a agência compartilhar uma melhoria, ela aparece aqui, com a situação, o que será ou foi feito e as evidências." />
      ) : (
        <div className="flex flex-col gap-8">
          {order.map((c) => {
            const list = shown.filter((i) => i.category === c);
            if (list.length === 0) return null;
            return (
              <section key={c} aria-labelledby={`cat-${c}`}>
                <h2 id={`cat-${c}`} className="mb-3 text-lg font-semibold">{CATEGORY_LABEL[c]}</h2>
                <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
                  {list.map((i) => (
                    <ImprovementCard key={i.id} i={i} agency={false} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
