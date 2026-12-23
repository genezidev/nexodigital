import { FileBarChart, Search } from "lucide-react";
import type { Metadata } from "next";
import { ListToolbar, keptParams } from "@/components/app/list-toolbar";
import { Pagination } from "@/components/app/pagination";
import { LIST_PAGE_SIZE, gridClass, matchesText, parseListParams, slicePage } from "@/lib/list-view";
import { inPeriod } from "@/lib/period";
import { todayIsoIn } from "@/lib/labels";
import { ClientScopeBar, NoClientSelected } from "@/components/app/client-scope-bar";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/states";
import { EditReportDraftDialog, NewReportDialog, NewReportVersionButton, PublishReportButton } from "@/components/fase3/doc-forms";
import { ReportCard } from "@/components/fase3/report-card";
import { can } from "@/server/authorization/permissions";
import { getDb } from "@/server/db/client";
import { loadAdminScope, one, type SearchParams } from "@/server/page-data";
import { listReports } from "@/server/services/reports";

export const metadata: Metadata = { title: "Relatórios" };

export default async function AdminReportsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const list = parseListParams((k) => one(params, k));
  const loaded = await guarded("/admin", async () => {
    const scope = await loadAdminScope(params);
    if (!scope.selected) return { scope, items: null, canWrite: false, canPublish: false };
    const ctx = scope.selected.ctx;
    return { scope, items: await listReports(getDb(), ctx), canWrite: can(ctx, "report:write"), canPublish: can(ctx, "report:publish") };
  });
  if (!loaded.ok) return loaded.view;
  const { scope, items, canWrite, canPublish } = loaded.data;
  const sel = scope.selected;
  const crumbs = [{ label: "Painel", href: "/admin" }, { label: "Relatórios" }];
  if (!sel || !items) {
    return (
      <>
        <PageHeader crumbs={crumbs} title="Relatórios" description="Auditoria inicial e relatórios mensais." />
        <ClientScopeBar action="/admin/reports" clients={scope.clients} />
        <NoClientSelected />
      </>
    );
  }
  const filtered = items.filter((r) => inPeriod(list.period, r.current.periodStart, r.current.periodEnd) && matchesText(list.q, r.title, r.current.summary));
  const paged = slicePage(filtered, list.page, LIST_PAGE_SIZE);
  return (
    <>
      <PageHeader crumbs={crumbs} title="Relatórios" description={sel.name} actions={canWrite ? <NewReportDialog clientId={sel.id} /> : undefined} />
      <ClientScopeBar action="/admin/reports" clients={scope.clients} selectedId={sel.id} />
      {items.length > 0 ? <ListToolbar basePath="/admin/reports" list={list} clientId={sel.id} today={todayIsoIn(sel.timezone, new Date())} /> : null}
      {items.length > 0 && filtered.length === 0 ? (
        <EmptyState icon={Search} title="Nada encontrado" description="Nada corresponde à busca ou ao período escolhido." />
      ) : items.length === 0 ? (
        <EmptyState icon={FileBarChart} title="Nenhum relatório ainda" description="Crie um rascunho. O cliente só vê depois que o administrador publicar." />
      ) : (
        <>
        <div className={gridClass(list.view)}>
          {paged.items.map((r) => (
            <ReportCard
              key={r.id}
              r={r}
              actions={
                canWrite ? (
                  r.current.status === "RASCUNHO" ? (
                    <>
                      <EditReportDraftDialog
                        clientId={sel.id}
                        versionId={r.current.id}
                        initial={{ periodStart: r.current.periodStart, periodEnd: r.current.periodEnd, summary: r.current.summary, highlights: r.current.highlights ?? "", limitations: r.current.limitations ?? "", learnings: r.current.learnings ?? "", nextSteps: r.current.nextSteps ?? "", documentUrl: r.current.documentUrl ?? "" }}
                      />
                      {canPublish ? <PublishReportButton clientId={sel.id} versionId={r.current.id} title={r.title} /> : <span className="self-center text-sm text-muted-foreground">Só o administrador publica.</span>}
                    </>
                  ) : (
                    <NewReportVersionButton clientId={sel.id} reportId={r.id} />
                  )
                ) : null
              }
            />
          ))}
        </div>
        <Pagination basePath="/admin/reports" page={paged.page} pageSize={LIST_PAGE_SIZE} total={paged.total} q={list.q} params={keptParams(list, sel.id)} />
        </>
      )}
    </>
  );
}
