import { BarChart3, Download } from "lucide-react";
import type { Metadata } from "next";
import { PeriodFilter } from "@/components/app/list-toolbar";
import { parsePeriod } from "@/lib/period";
import { ClientScopeBar, NoClientSelected } from "@/components/app/client-scope-bar";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { PurgeDialog } from "@/components/app/purge-dialog";
import { EmptyState } from "@/components/app/states";
import { MetricCards } from "@/components/fase4/metric-cards";
import { ImportMetricsDialog, NewAccountDialog, PublishMetricsDialog, RecordMetricDialog, UpdateMetricDialog } from "@/components/fase4/metric-forms";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDay, todayIsoIn } from "@/lib/labels";
import { can } from "@/server/authorization/permissions";
import { getDb } from "@/server/db/client";
import { metricDef, ORIGIN_LABEL } from "@/server/domain/metrics";
import { loadAdminScope, one, type SearchParams } from "@/server/page-data";
import { loadMetrics, NETWORK_LABEL, type Network } from "@/server/services/metrics";

export const metadata: Metadata = { title: "Indicadores" };

const label = (a: { network: string; handle: string }) => `${NETWORK_LABEL[a.network as Network] ?? a.network} ${a.handle}`;

export default async function AdminMetricsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const period = parsePeriod((k) => one(params, k));
  const loaded = await guarded("/admin", async () => {
    const scope = await loadAdminScope(params);
    if (!scope.selected) return { scope, data: null, canWrite: false, canImport: false, canPublish: false };
    const ctx = scope.selected.ctx;
    return { scope, data: await loadMetrics(getDb(), ctx, { from: period.from, to: period.to }), canWrite: can(ctx, "metric:write"), canImport: can(ctx, "metric:import"), canPublish: can(ctx, "metric:publish") };
  });
  if (!loaded.ok) return loaded.view;
  const { scope, data, canWrite, canImport, canPublish } = loaded.data;
  const sel = scope.selected;
  const isAdmin = scope.actor.role === "ADMIN";
  const crumbs = [{ label: "Painel", href: "/admin" }, { label: "Indicadores" }];
  if (!sel || !data) {
    return (
      <>
        <PageHeader crumbs={crumbs} title="Indicadores" description="Números por canal, com fonte e comparação." />
        <ClientScopeBar action="/admin/metrics" clients={scope.clients} />
        <NoClientSelected />
      </>
    );
  }
  const accounts = data.accounts.map((a) => ({ id: a.id, label: label(a), active: a.active }));
  const range = new URLSearchParams(Object.entries({ from: period.from, to: period.to }).filter((e): e is [string, string] => !!e[1])).toString();
  const name = (id: string) => accounts.find((a) => a.id === id)?.label ?? "Canal";
  return (
    <>
      <PageHeader crumbs={crumbs} title="Indicadores" description={sel.name} />
      <ClientScopeBar action="/admin/metrics" clients={scope.clients} selectedId={sel.id} />
      <div className="mb-6 flex flex-wrap gap-2">
        {canWrite ? <NewAccountDialog clientId={sel.id} /> : null}
        {canWrite && accounts.some((a) => a.active) ? <RecordMetricDialog clientId={sel.id} accounts={accounts} /> : null}
        {canWrite && accounts.some((a) => a.active) ? <ImportMetricsDialog clientId={sel.id} accounts={accounts} canConfirm={canImport} /> : null}
        {canPublish ? <PublishMetricsDialog clientId={sel.id} pending={data.pendingPublish} /> : null}
        {data.rows.length > 0 ? (
          <a className={buttonVariants({ variant: "outline" })} href={`/api/admin/clients/${sel.id}/metrics/export${range ? `?${range}` : ""}`} download>
            <Download aria-hidden="true" /> Baixar CSV
          </a>
        ) : null}
      </div>
      {data.pendingPublish > 0 ? (
        <p role="note" className="mb-6 rounded-xl border bg-card p-4 text-sm" data-testid="pending-publish-note">
          <strong>{data.pendingPublish} número(s) ainda estão como rascunho:</strong> só você vê. O cliente só enxerga os números depois que você usar <em>Publicar para o cliente</em>.
        </p>
      ) : null}
      {data.any ? <PeriodFilter basePath="/admin/metrics" period={period} today={todayIsoIn(sel.timezone, new Date())} keep={{ client: sel.id }} /> : null}
      {accounts.length === 0 ? (
        <EmptyState icon={BarChart3} title="Nenhum canal cadastrado" description="Cadastre o canal do cliente (por exemplo, o Instagram) para registrar ou importar números." />
      ) : data.any && data.rows.length === 0 ? (
        <EmptyState icon={BarChart3} title="Nenhum número neste período" description="Escolha outro mês, semana ou datas acima." />
      ) : data.rows.length === 0 ? (
        <EmptyState icon={BarChart3} title="Nenhum número ainda" description="Registre um número ou importe um CSV. O cliente só vê depois que você publicar." />
      ) : (
        <div className="flex flex-col gap-8">
          <section aria-labelledby="cards-h">
            <h2 id="cards-h" className="mb-3 text-lg font-semibold">Resumo (inclui rascunhos)</h2>
            <MetricCards cards={data.cards} accountLabel={name} />
          </section>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Todos os números atuais</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Indicadores registrados, do período mais recente para o mais antigo</caption>
                <thead>
                  <tr className="border-b">
                    <th scope="col" className="py-2 pr-3">Canal</th>
                    <th scope="col" className="py-2 pr-3">Métrica</th>
                    <th scope="col" className="py-2 pr-3">Período</th>
                    <th scope="col" className="py-2 pr-3">Valor</th>
                    <th scope="col" className="py-2 pr-3">Fonte</th>
                    <th scope="col" className="py-2 pr-3">Situação</th>
                    {isAdmin || canWrite ? <th scope="col" className="py-2 pr-3"><span className="sr-only">Ações</span></th> : null}
                  </tr>
                </thead>
                <tbody>
                  {data.rows.slice(0, 200).map((r) => (
                    <tr key={r.id} className="border-b last:border-0">
                      <td className="py-2 pr-3">{name(r.accountId)}</td>
                      <td className="py-2 pr-3">{metricDef(r.metricKey)?.label ?? r.metricKey}{r.origin !== "NAO_INFORMADO" ? ` · ${ORIGIN_LABEL[r.origin]}` : ""}</td>
                      <td className="py-2 pr-3">{r.periodStart === r.periodEnd ? formatDay(r.periodStart) : `${formatDay(r.periodStart)} a ${formatDay(r.periodEnd)}`}</td>
                      <td className="py-2 pr-3">{r.value.toLocaleString("pt-BR")}</td>
                      <td className="py-2 pr-3">{r.source}{r.method === "IMPORTACAO" ? " (importado)" : ""}</td>
                      <td className="py-2 pr-3">
                        <Badge variant={r.published ? "success" : "warning"}>{r.published ? "Publicado" : "Rascunho"}</Badge>
                        {r.revision > 1 ? <span className="ml-2 text-muted-foreground">rev. {r.revision}</span> : null}
                        {r.history?.length ? (
                          <details className="mt-1 text-muted-foreground">
                            <summary className="cursor-pointer">Histórico<span className="sr-only"> de {metricDef(r.metricKey)?.label ?? r.metricKey}</span></summary>
                            <ul>
                              {r.history.map((h) => (
                                <li key={h.revision}>
                                  rev. {h.revision}: {h.value.toLocaleString("pt-BR")} em {formatDay(h.collectedOn)}{h.published ? " (publicado)" : ""}
                                </li>
                              ))}
                            </ul>
                          </details>
                        ) : null}
                      </td>
                      {isAdmin || canWrite ? (
                        <td className="py-2 pr-3">
                          <div className="flex flex-wrap gap-2">
                            {canWrite && accounts.some((a) => a.id === r.accountId && a.active) ? (
                              <UpdateMetricDialog key={r.id} clientId={sel.id} rowId={r.id} label={`${metricDef(r.metricKey)?.label ?? r.metricKey} de ${name(r.accountId)}, período ${r.periodStart}`} row={r} canPublish={canPublish} />
                            ) : null}
                            {isAdmin ? <PurgeDialog target={{ kind: "item", item: "metric", clientId: sel.id, id: r.id }} label={`Excluir o número ${metricDef(r.metricKey)?.label ?? r.metricKey} de ${name(r.accountId)}, período ${r.periodStart}`} /> : null}
                          </div>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>
      )}
    </>
  );
}
