import { Link2 } from "lucide-react";
import type { Metadata } from "next";
import { ClientScopeBar, NoClientSelected } from "@/components/app/client-scope-bar";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { PurgeDialog } from "@/components/app/purge-dialog";
import { EmptyState } from "@/components/app/states";
import { LinkBoard } from "@/components/fase4/link-board";
import { NewLinkButtonDialog, NewLinkPageDialog, PublishLinksDialog, RecordLinkMetricDialog, ToggleLinkActiveButton } from "@/components/fase4/link-forms";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDay } from "@/lib/labels";
import { can } from "@/server/authorization/permissions";
import { getDb } from "@/server/db/client";
import { loadAdminScope, type SearchParams } from "@/server/page-data";
import { linkMetricLabel, loadLinks } from "@/server/services/links";

export const metadata: Metadata = { title: "Central de links" };

export default async function AdminLinksPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const loaded = await guarded("/admin", async () => {
    const scope = await loadAdminScope(await searchParams);
    if (!scope.selected) return { scope, data: null, canWrite: false, canPublish: false };
    const ctx = scope.selected.ctx;
    return { scope, data: await loadLinks(getDb(), ctx), canWrite: can(ctx, "link:write"), canPublish: can(ctx, "link:publish") };
  });
  if (!loaded.ok) return loaded.view;
  const { scope, data, canWrite, canPublish } = loaded.data;
  const sel = scope.selected;
  const isAdmin = scope.actor.role === "ADMIN";
  const crumbs = [{ label: "Painel", href: "/admin" }, { label: "Central de links" }];
  if (!sel || !data) {
    return (
      <>
        <PageHeader crumbs={crumbs} title="Central de links" description="Páginas de links, botões e números, cadastrados à mão." />
        <ClientScopeBar action="/admin/links" clients={scope.clients} />
        <NoClientSelected />
      </>
    );
  }
  const name = (pageId: string, buttonId: string | null) => {
    const p = data.pages.find((x) => x.id === pageId);
    return `${p?.title ?? "Página"}${buttonId ? ` · ${p?.buttons.find((b) => b.id === buttonId)?.label ?? "botão"}` : ""}`;
  };
  return (
    <>
      <PageHeader crumbs={crumbs} title="Central de links" description={sel.name} />
      <ClientScopeBar action="/admin/links" clients={scope.clients} selectedId={sel.id} />
      <div className="mb-6 flex flex-wrap gap-2">
        {canWrite ? <NewLinkPageDialog clientId={sel.id} /> : null}
        {canWrite && data.pages.some((p) => p.active) ? <NewLinkButtonDialog clientId={sel.id} pages={data.pages} /> : null}
        {canWrite && data.pages.some((p) => p.active) ? <RecordLinkMetricDialog clientId={sel.id} pages={data.pages} /> : null}
        {canPublish ? <PublishLinksDialog clientId={sel.id} pending={data.pendingPublish} /> : null}
      </div>
      {data.pages.length === 0 ? (
        <EmptyState icon={Link2} title="Nenhuma página de links" description="Cadastre a página de links do cliente, os botões e depois os números de visitas e cliques. O cliente só vê o que você publicar." />
      ) : (
        <div className="flex flex-col gap-8">
          <section aria-labelledby="board-h">
            <h2 id="board-h" className="mb-3 text-lg font-semibold">Resumo (inclui rascunhos)</h2>
            <LinkBoard
              pages={data.pages}
              cards={data.cards}
              rates={data.rates}
              actions={
                canWrite || isAdmin
                  ? (p, b) => (
                      <>
                        {canWrite ? <ToggleLinkActiveButton clientId={sel.id} kind={b ? "button" : "page"} id={b ? b.id : p.id} active={b ? b.active : p.active} label={b ? b.label : p.title} /> : null}
                        {isAdmin ? <PurgeDialog target={{ kind: "item", item: b ? "link_button" : "link_page", clientId: sel.id, id: b ? b.id : p.id }} label={b ? `Excluir o botão ${b.label}` : `Excluir a página ${p.title}`} /> : null}
                      </>
                    )
                  : undefined
              }
            />
          </section>
          {data.rows.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Todos os números atuais</CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <caption className="sr-only">Números de links registrados, do período mais recente para o mais antigo</caption>
                  <thead>
                    <tr className="border-b">
                      <th scope="col" className="py-2 pr-3">Onde</th>
                      <th scope="col" className="py-2 pr-3">Número</th>
                      <th scope="col" className="py-2 pr-3">Período</th>
                      <th scope="col" className="py-2 pr-3">Valor</th>
                      <th scope="col" className="py-2 pr-3">Fonte</th>
                      <th scope="col" className="py-2 pr-3">Situação</th>
                      {isAdmin ? <th scope="col" className="py-2 pr-3"><span className="sr-only">Ações</span></th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.slice(0, 200).map((r) => (
                      <tr key={r.id} className="border-b last:border-0">
                        <td className="py-2 pr-3">{name(r.pageId, r.buttonId)}</td>
                        <td className="py-2 pr-3">{linkMetricLabel(r.metricKey)}</td>
                        <td className="py-2 pr-3">{r.periodStart === r.periodEnd ? formatDay(r.periodStart) : `${formatDay(r.periodStart)} a ${formatDay(r.periodEnd)}`}</td>
                        <td className="py-2 pr-3">{r.value.toLocaleString("pt-BR")}</td>
                        <td className="py-2 pr-3">{r.source}</td>
                        <td className="py-2 pr-3">
                          <Badge variant={r.published ? "success" : "warning"}>{r.published ? "Publicado" : "Rascunho"}</Badge>
                          {r.revision > 1 ? <span className="ml-2 text-muted-foreground">rev. {r.revision}</span> : null}
                        </td>
                        {isAdmin ? (
                          <td className="py-2 pr-3">
                            <PurgeDialog target={{ kind: "item", item: "link_metric", clientId: sel.id, id: r.id }} label={`Excluir o número ${linkMetricLabel(r.metricKey)} de ${name(r.pageId, r.buttonId)}, período ${r.periodStart}`} />
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          ) : null}
        </div>
      )}
    </>
  );
}
