import { FileBarChart } from "lucide-react";
import type { Metadata } from "next";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { NoActiveClient } from "@/components/app/portal-gate";
import { EmptyState } from "@/components/app/states";
import { ReportCard } from "@/components/fase3/report-card";
import { getDb } from "@/server/db/client";
import { loadPortalScope } from "@/server/page-data";
import { listReports } from "@/server/services/reports";

export const metadata: Metadata = { title: "Relatórios" };

const crumbs = [{ label: "Início", href: "/portal" }, { label: "Relatórios" }];

// Dono e colaborador veem so relatorio PUBLICADO (a RLS esconde rascunho e versoes substituidas).
export default async function PortalReportsPage() {
  const loaded = await guarded("/portal", async () => {
    const scope = await loadPortalScope();
    return { scope, items: scope.active ? await listReports(getDb(), scope.active.ctx) : [] };
  });
  if (!loaded.ok) return loaded.view;
  const { scope, items } = loaded.data;
  if (!scope.active) return <NoActiveClient crumbs={crumbs} title="Relatórios" />;
  return (
    <>
      <PageHeader crumbs={crumbs} title="Relatórios" description={scope.active.name} />
      {items.length === 0 ? (
        <EmptyState icon={FileBarChart} title="Nenhum relatório publicado" description="Quando a agência publicar um relatório, ele aparece aqui." />
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
          {items.map((r) => (
            <ReportCard key={r.id} r={r} />
          ))}
        </div>
      )}
    </>
  );
}
