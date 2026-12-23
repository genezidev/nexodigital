import { FileSignature, Search } from "lucide-react";
import type { Metadata } from "next";
import { ListToolbar, keptParams } from "@/components/app/list-toolbar";
import { Pagination } from "@/components/app/pagination";
import { LIST_PAGE_SIZE, gridClass, matchesText, parseListParams, slicePage } from "@/lib/list-view";
import { inPeriod } from "@/lib/period";
import { todayIsoIn } from "@/lib/labels";
import { ClientScopeBar, NoClientSelected } from "@/components/app/client-scope-bar";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { PurgeDialog } from "@/components/app/purge-dialog";
import { AccessDenied, EmptyState } from "@/components/app/states";
import { ContractStateButtons, MarkSignedDialog, NewContractDialog, NewContractVersionDialog } from "@/components/fase3/doc-forms";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDay } from "@/lib/labels";
import { can } from "@/server/authorization/permissions";
import { getDb } from "@/server/db/client";
import { loadAdminScope, one, type SearchParams } from "@/server/page-data";
import { listContracts } from "@/server/services/contracts";

export const metadata: Metadata = { title: "Contratos" };

const STATUS_LABEL: Record<string, string> = { RASCUNHO: "Rascunho", ENVIADO: "Enviado", ASSINADO: "Assinado", ENCERRADO: "Encerrado" };

export default async function AdminContractsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const list = parseListParams((k) => one(params, k));
  const loaded = await guarded("/admin", async () => {
    const scope = await loadAdminScope(params);
    if (!scope.selected) return { scope, items: null, denied: false, canManage: false };
    const ctx = scope.selected.ctx;
    if (!can(ctx, "contract:read")) return { scope, items: null, denied: true, canManage: false };
    return { scope, items: await listContracts(getDb(), ctx), denied: false, canManage: can(ctx, "contract:manage") };
  });
  if (!loaded.ok) return loaded.view;
  const { scope, items, denied, canManage } = loaded.data;
  const sel = scope.selected;
  const isAdmin = scope.actor.role === "ADMIN";
  const crumbs = [{ label: "Painel", href: "/admin" }, { label: "Contratos" }];
  if (!sel) {
    return (
      <>
        <PageHeader crumbs={crumbs} title="Contratos" description="Documentos por link, com versões." />
        <ClientScopeBar action="/admin/contracts" clients={scope.clients} />
        <NoClientSelected />
      </>
    );
  }
  const filtered = (items ?? []).filter((c) => inPeriod(list.period, c.startsOn, c.endsOn) && matchesText(list.q, c.title));
  const paged = slicePage(filtered, list.page, LIST_PAGE_SIZE);
  return (
    <>
      <PageHeader crumbs={crumbs} title="Contratos" description={sel.name} actions={canManage ? <NewContractDialog clientId={sel.id} /> : undefined} />
      <ClientScopeBar action="/admin/contracts" clients={scope.clients} selectedId={sel.id} />
      {items && items.length > 0 ? <ListToolbar basePath="/admin/contracts" list={list} clientId={sel.id} today={todayIsoIn(sel.timezone, new Date())} /> : null}
      {denied || !items ? (
        <AccessDenied homeHref="/admin" />
      ) : items.length > 0 && filtered.length === 0 ? (
        <EmptyState icon={Search} title="Nada encontrado" description="Nada corresponde à busca ou ao período escolhido." />
      ) : items.length === 0 ? (
        <EmptyState icon={FileSignature} title="Nenhum contrato ainda" description={canManage ? "Crie o primeiro contrato deste cliente com o link do documento." : "Quando houver contratos deste cliente, eles aparecem aqui."} />
      ) : (
        <>
        <div className={gridClass(list.view)}>
          {paged.items.map((c) => (
            <Card key={c.id}>
              <CardHeader>
                <CardTitle className="flex flex-wrap items-center gap-2">
                  {c.title}
                  <Badge variant={c.status === "ASSINADO" ? "success" : c.status === "ENCERRADO" ? "secondary" : "outline"}>{STATUS_LABEL[c.status] ?? c.status}</Badge>
                  <Badge variant={c.visibility === "COMPARTILHADO" ? "secondary" : "outline"}>{c.visibility === "COMPARTILHADO" ? "Compartilhado com o cliente" : "Só a agência"}</Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 text-sm">
                <p>
                  Vigência: {c.startsOn ? formatDay(c.startsOn) : "—"} a {c.endsOn ? formatDay(c.endsOn) : "sem data de fim"} · {c.versionCount} versão(ões)
                </p>
                {c.currentVersion ? (
                  <p>
                    Documento (versão {c.currentVersion.number}):{" "}
                    <a href={c.currentVersion.documentUrl} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-4">
                      {new URL(c.currentVersion.documentUrl).host} (abre em nova aba)
                    </a>
                    {c.currentVersion.note ? ` · ${c.currentVersion.note}` : ""}
                  </p>
                ) : null}
                {c.signingUrl ? (
                  <p>
                    Link de assinatura:{" "}
                    <a href={c.signingUrl} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-4">
                      {new URL(c.signingUrl).host}
                    </a>
                  </p>
                ) : null}
                {c.status === "ASSINADO" ? (
                  <p>
                    Assinado por <strong>{c.signedBy}</strong> em {c.signedOn ? formatDay(c.signedOn) : "—"}.{" "}
                    {c.signedEvidenceUrl ? (
                      <a href={c.signedEvidenceUrl} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-4">
                        Documento assinado
                      </a>
                    ) : null}
                  </p>
                ) : null}
                {canManage && c.status !== "ENCERRADO" ? (
                  <div className="flex flex-wrap gap-2">
                    <NewContractVersionDialog clientId={sel.id} contractId={c.id} />
                    <ContractStateButtons clientId={sel.id} contract={c} />
                    {c.status === "ENVIADO" ? <MarkSignedDialog clientId={sel.id} contractId={c.id} /> : null}
                  </div>
                ) : null}
                {isAdmin ? (
                  <div>
                    <PurgeDialog target={{ kind: "item", item: "contract", clientId: sel.id, id: c.id }} label={`Excluir o contrato ${c.title}`} />
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
        <Pagination basePath="/admin/contracts" page={paged.page} pageSize={LIST_PAGE_SIZE} total={paged.total} q={list.q} params={keptParams(list, sel.id)} />
        </>
      )}
    </>
  );
}
