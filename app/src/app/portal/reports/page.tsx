import { FileBarChart, Search } from "lucide-react";
import type { Metadata } from "next";
import { ListToolbar, keptParams } from "@/components/app/list-toolbar";
import { Pagination } from "@/components/app/pagination";
import { LIST_PAGE_SIZE, gridClass, matchesText, parseListParams, slicePage } from "@/lib/list-view";
import { inPeriod } from "@/lib/period";
import { todayIsoIn } from "@/lib/labels";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { NoActiveClient } from "@/components/app/portal-gate";
import { EmptyState } from "@/components/app/states";
import { ReportCard } from "@/components/fase3/report-card";
import { getDb } from "@/server/db/client";
import { loadPortalScope, one, type SearchParams } from "@/server/page-data";
import { listReports } from "@/server/services/reports";

export const metadata: Metadata = { title: "Relatórios" };

const crumbs = [{ label: "Início", href: "/portal" }, { label: "Relatórios" }];

// Dono e colaborador veem so relatorio PUBLICADO (a RLS esconde rascunho e versoes substituidas).
export default async function PortalReportsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const list = parseListParams((k) => one(params, k));
  const loaded = await guarded("/portal", async () => {
    const scope = await loadPortalScope();
    return { scope, items: scope.active ? await listReports(getDb(), scope.active.ctx) : [] };
  });
  if (!loaded.ok) return loaded.view;
  const { scope, items } = loaded.data;
  if (!scope.active) return <NoActiveClient crumbs={crumbs} title="Relatórios" />;
  const filtered = items.filter((r) => inPeriod(list.period, r.current.periodStart, r.current.periodEnd) && matchesText(list.q, r.title, r.current.summary));
  const paged = slicePage(filtered, list.page, LIST_PAGE_SIZE);
  return (
    <>
      <PageHeader crumbs={crumbs} title="Relatórios" description={scope.active.name} />
      {items.length > 0 ? <ListToolbar basePath="/portal/reports" list={list} today={todayIsoIn(scope.active.timezone, new Date())} /> : null}
      {items.length > 0 && filtered.length === 0 ? (
        <EmptyState icon={Search} title="Nada encontrado" description="Nada corresponde à busca ou ao período escolhido." />
      ) : items.length === 0 ? (
        <EmptyState icon={FileBarChart} title="Nenhum relatório publicado" description="Quando a agência publicar um relatório, ele aparece aqui." />
      ) : (
        <>
        <div className={gridClass(list.view)}>
          {paged.items.map((r) => (
            <ReportCard key={r.id} r={r} />
          ))}
        </div>
        <Pagination basePath="/portal/reports" page={paged.page} pageSize={LIST_PAGE_SIZE} total={paged.total} q={list.q} params={keptParams(list)} />
        </>
      )}
    </>
  );
}
