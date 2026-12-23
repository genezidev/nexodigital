import { BarChart3, Download } from "lucide-react";
import type { Metadata } from "next";
import { PeriodFilter } from "@/components/app/list-toolbar";
import { parsePeriod } from "@/lib/period";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { NoActiveClient } from "@/components/app/portal-gate";
import { EmptyState } from "@/components/app/states";
import { MetricCards } from "@/components/fase4/metric-cards";
import { buttonVariants } from "@/components/ui/button";
import { formatDay, todayIsoIn } from "@/lib/labels";
import { getDb } from "@/server/db/client";
import { loadPortalScope, one, type SearchParams } from "@/server/page-data";
import { loadMetrics, NETWORK_LABEL, type Network } from "@/server/services/metrics";

export const metadata: Metadata = { title: "Indicadores" };

const crumbs = [{ label: "Início", href: "/portal" }, { label: "Indicadores" }];

// Dono e colaborador veem so o PUBLICADO (a RLS esconde rascunho). Sem numero, sem cartao: nunca um zero inventado.
export default async function PortalMetricsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const period = parsePeriod((k) => one(params, k));
  const loaded = await guarded("/portal", async () => {
    const scope = await loadPortalScope();
    return { scope, data: scope.active ? await loadMetrics(getDb(), scope.active.ctx, { from: period.from, to: period.to }) : null };
  });
  if (!loaded.ok) return loaded.view;
  const { scope, data } = loaded.data;
  if (!scope.active || !data) return <NoActiveClient crumbs={crumbs} title="Indicadores" />;
  const name = (id: string) => {
    const a = data.accounts.find((x) => x.id === id);
    return a ? `${NETWORK_LABEL[a.network as Network] ?? a.network} ${a.handle}` : "Canal";
  };
  const range = new URLSearchParams(Object.entries({ from: period.from, to: period.to }).filter((e): e is [string, string] => !!e[1])).toString();
  return (
    <>
      <PageHeader crumbs={crumbs} title="Indicadores" description={scope.active.name} />
      {data.any ? <PeriodFilter basePath="/portal/metrics" period={period} today={todayIsoIn(scope.active.timezone, new Date())} /> : null}
      {data.any && data.rows.length === 0 ? (
        <EmptyState icon={BarChart3} title="Nenhum indicador neste período" description="Escolha outro mês, semana ou datas acima." />
      ) : data.rows.length === 0 ? (
        <EmptyState icon={BarChart3} title="Nenhum indicador publicado" description="Quando a agência publicar os números do período, eles aparecem aqui, com a comparação e a fonte." />
      ) : (
        <>
          <p className="mb-4 text-sm text-muted-foreground">
            {data.updatedAt ? `Atualizado em ${formatDay(data.updatedAt.slice(0, 10))}. ` : ""}A variação só aparece quando o período anterior é equivalente (mesmo tamanho e mesma fonte). “N/D” quer dizer que não há base justa para comparar.
          </p>
          <MetricCards cards={data.cards} accountLabel={name} />
          <div className="mt-6">
            <a className={buttonVariants({ variant: "outline" })} href={`/api/portal/metrics/export${range ? `?${range}` : ""}`} download>
              <Download aria-hidden="true" /> Baixar CSV
            </a>
          </div>
        </>
      )}
    </>
  );
}
