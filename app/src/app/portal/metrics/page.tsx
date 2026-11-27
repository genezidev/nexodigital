import { BarChart3, Download } from "lucide-react";
import type { Metadata } from "next";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { NoActiveClient } from "@/components/app/portal-gate";
import { EmptyState } from "@/components/app/states";
import { MetricCards } from "@/components/fase4/metric-cards";
import { buttonVariants } from "@/components/ui/button";
import { formatDay } from "@/lib/labels";
import { getDb } from "@/server/db/client";
import { loadPortalScope } from "@/server/page-data";
import { loadMetrics, NETWORK_LABEL, type Network } from "@/server/services/metrics";

export const metadata: Metadata = { title: "Indicadores" };

const crumbs = [{ label: "Início", href: "/portal" }, { label: "Indicadores" }];

// Dono e colaborador veem so o PUBLICADO (a RLS esconde rascunho). Sem numero, sem cartao: nunca um zero inventado.
export default async function PortalMetricsPage() {
  const loaded = await guarded("/portal", async () => {
    const scope = await loadPortalScope();
    return { scope, data: scope.active ? await loadMetrics(getDb(), scope.active.ctx) : null };
  });
  if (!loaded.ok) return loaded.view;
  const { scope, data } = loaded.data;
  if (!scope.active || !data) return <NoActiveClient crumbs={crumbs} title="Indicadores" />;
  const name = (id: string) => {
    const a = data.accounts.find((x) => x.id === id);
    return a ? `${NETWORK_LABEL[a.network as Network] ?? a.network} ${a.handle}` : "Canal";
  };
  return (
    <>
      <PageHeader crumbs={crumbs} title="Indicadores" description={scope.active.name} />
      {data.rows.length === 0 ? (
        <EmptyState icon={BarChart3} title="Nenhum indicador publicado" description="Quando a agência publicar os números do período, eles aparecem aqui, com a comparação e a fonte." />
      ) : (
        <>
          <p className="mb-4 text-sm text-muted-foreground">
            {data.updatedAt ? `Atualizado em ${formatDay(data.updatedAt.slice(0, 10))}. ` : ""}A variação só aparece quando o período anterior é equivalente (mesmo tamanho e mesma fonte). “N/D” quer dizer que não há base justa para comparar.
          </p>
          <MetricCards cards={data.cards} accountLabel={name} />
          <div className="mt-6">
            <a className={buttonVariants({ variant: "outline" })} href="/api/portal/metrics/export" download>
              <Download aria-hidden="true" /> Baixar CSV
            </a>
          </div>
        </>
      )}
    </>
  );
}
