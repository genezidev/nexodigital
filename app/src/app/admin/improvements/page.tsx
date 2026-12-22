import { cookies } from "next/headers";
import { CyclePicker } from "@/components/app/cycle-picker";
import { RememberCycle } from "@/components/app/remember-cycle";
import { ALL_CYCLES, NO_CYCLE, chooseCycle, cycleCookie, inCycle } from "@/lib/cycle-choice";
import { cycleLabel } from "@/lib/cycle-period";
import { todayIsoIn } from "@/lib/labels";
import { Sparkles } from "lucide-react";
import type { Metadata } from "next";
import { ClientScopeBar, NoClientSelected } from "@/components/app/client-scope-bar";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { PurgeDialog } from "@/components/app/purge-dialog";
import { EmptyState } from "@/components/app/states";
import { ImprovementCard } from "@/components/fase4/improvement-card";
import { AddEvidenceDialog, ChangeStatusDialog, EditImprovementDialog, NewImprovementDialog, ShareToggleButton } from "@/components/fase4/improvement-forms";
import { can } from "@/server/authorization/permissions";
import { getDb } from "@/server/db/client";
import { isFrozen } from "@/server/domain/improvement-state";
import { loadAdminScope, one, type SearchParams } from "@/server/page-data";
import { cycleAgencyOut } from "@/server/http/dto-fase2";
import { pageCyclesFor } from "@/server/services/queries";
import { loadImprovements } from "@/server/services/improvements";

export const metadata: Metadata = { title: "Melhorias" };

export default async function AdminImprovementsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const loaded = await guarded("/admin", async () => {
    const params = await searchParams;
    const scope = await loadAdminScope(params);
    if (!scope.selected) return { scope, items: null, cycles: [], chosen: ALL_CYCLES, cookie: "", canWrite: false, canShare: false };
    const ctx = scope.selected.ctx;
    const cycles = (await pageCyclesFor(getDb(), ctx, { page: 1, pageSize: 60, dir: "desc" })).items.map((c) => cycleAgencyOut.parse(c));
    const cookie = cycleCookie("melhorias", scope.selected.id);
    const chosen = chooseCycle(cycles, todayIsoIn(scope.selected.timezone, new Date()), one(params, "cycle"), (await cookies()).get(cookie)?.value, [NO_CYCLE]);
    return { scope, items: await loadImprovements(getDb(), ctx), cycles, chosen, cookie, canWrite: can(ctx, "improvement:write"), canShare: can(ctx, "improvement:share") };
  });
  if (!loaded.ok) return loaded.view;
  const { scope, items, cycles, chosen, cookie, canWrite, canShare } = loaded.data;
  const sel = scope.selected;
  const isAdmin = scope.actor.role === "ADMIN";
  const crumbs = [{ label: "Painel", href: "/admin" }, { label: "Melhorias" }];
  if (!sel || !items) {
    return (
      <>
        <PageHeader crumbs={crumbs} title="Melhorias" description="O que a agência faz pelo cliente, com prova." />
        <ClientScopeBar action="/admin/improvements" clients={scope.clients} />
        <NoClientSelected />
      </>
    );
  }
  const shown = inCycle(items, cycles, chosen);
  return (
    <>
      <PageHeader crumbs={crumbs} title="Melhorias" description={sel.name} actions={canWrite ? <NewImprovementDialog clientId={sel.id} /> : undefined} />
      <ClientScopeBar action="/admin/improvements" clients={scope.clients} selectedId={sel.id} />
      <RememberCycle cookie={cookie} value={chosen} />
      <CyclePicker basePath="/admin/improvements" clientId={sel.id} value={chosen} options={[...cycles.map((c) => ({ value: c.id, label: cycleLabel(c) })), { value: NO_CYCLE, label: "Sem ciclo" }, { value: ALL_CYCLES, label: "Todos os ciclos" }]} />
      {items.length > 0 && shown.length === 0 ? (
        <EmptyState icon={Sparkles} title="Nenhuma melhoria neste ciclo" description="A melhoria entra no ciclo pela data dela. Escolha outro ciclo acima." />
      ) : shown.length === 0 ? (
        <EmptyState icon={Sparkles} title="Nenhuma melhoria registrada" description="Registre o que a agência faz pelo cliente. O cliente vê o que o administrador compartilhar." />
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
          {shown.map((i) => (
            <ImprovementCard
              key={i.id}
              i={i}
              agency
              actions={
                canWrite ? (
                  <>
                    {isFrozen(i) ? null : <EditImprovementDialog clientId={sel.id} i={i} />}
                    <ChangeStatusDialog clientId={sel.id} id={i.id} title={i.title} status={i.status} />
                    {i.status === "CANCELADA" ? null : <AddEvidenceDialog clientId={sel.id} id={i.id} title={i.title} />}
                    {canShare && i.status !== "CANCELADA" ? <ShareToggleButton clientId={sel.id} id={i.id} title={i.title} visibility={i.visibility} /> : null}
                    {isAdmin ? <PurgeDialog target={{ kind: "item", item: "improvement", clientId: sel.id, id: i.id }} label={`Excluir a melhoria ${i.title}`} /> : null}
                  </>
                ) : null
              }
            />
          ))}
        </div>
      )}
    </>
  );
}
