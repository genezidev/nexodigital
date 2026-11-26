import { FileBarChart } from "lucide-react";
import type { Metadata } from "next";
import { ClientScopeBar, NoClientSelected } from "@/components/app/client-scope-bar";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/states";
import { EditReportDraftDialog, NewReportDialog, NewReportVersionButton, PublishReportButton } from "@/components/fase3/doc-forms";
import { ReportCard } from "@/components/fase3/report-card";
import { can } from "@/server/authorization/permissions";
import { getDb } from "@/server/db/client";
import { loadAdminScope, type SearchParams } from "@/server/page-data";
import { listReports } from "@/server/services/reports";

export const metadata: Metadata = { title: "Relatórios" };

export default async function AdminReportsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const loaded = await guarded("/admin", async () => {
    const scope = await loadAdminScope(await searchParams);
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
  return (
    <>
      <PageHeader crumbs={crumbs} title="Relatórios" description={sel.name} actions={canWrite ? <NewReportDialog clientId={sel.id} /> : undefined} />
      <ClientScopeBar action="/admin/reports" clients={scope.clients} selectedId={sel.id} />
      {items.length === 0 ? (
        <EmptyState icon={FileBarChart} title="Nenhum relatório ainda" description="Crie um rascunho. O cliente só vê depois que o administrador publicar." />
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
          {items.map((r) => (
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
      )}
    </>
  );
}
