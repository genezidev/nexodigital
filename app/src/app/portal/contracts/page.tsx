import { FileSignature, Search } from "lucide-react";
import type { Metadata } from "next";
import { ListToolbar, keptParams } from "@/components/app/list-toolbar";
import { Pagination } from "@/components/app/pagination";
import { LIST_PAGE_SIZE, gridClass, matchesText, parseListParams, slicePage } from "@/lib/list-view";
import { inPeriod } from "@/lib/period";
import { todayIsoIn } from "@/lib/labels";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { NoActiveClient } from "@/components/app/portal-gate";
import { AccessDenied, EmptyState } from "@/components/app/states";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDay } from "@/lib/labels";
import { can } from "@/server/authorization/permissions";
import { getDb } from "@/server/db/client";
import { loadPortalScope, one, type SearchParams } from "@/server/page-data";
import { listContracts } from "@/server/services/contracts";

export const metadata: Metadata = { title: "Contratos" };

const crumbs = [{ label: "Início", href: "/portal" }, { label: "Contratos" }];
const STATUS_LABEL: Record<string, string> = { ENVIADO: "Enviado", ASSINADO: "Assinado", ENCERRADO: "Encerrado" };

// So o dono do cliente, e so os contratos que a agencia COMPARTILHOU (a RLS repete). Colaborador nunca ve contratos.
export default async function PortalContractsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const list = parseListParams((k) => one(params, k));
  const loaded = await guarded("/portal", async () => {
    const scope = await loadPortalScope();
    if (!scope.active || !can(scope.active.ctx, "contract:read")) return { scope, items: null };
    return { scope, items: await listContracts(getDb(), scope.active.ctx) };
  });
  if (!loaded.ok) return loaded.view;
  const { scope, items } = loaded.data;
  if (!scope.active) return <NoActiveClient crumbs={crumbs} title="Contratos" />;
  if (!items) {
    return (
      <>
        <PageHeader crumbs={crumbs} title="Contratos" />
        <AccessDenied homeHref="/portal" />
      </>
    );
  }
  const filtered = items.filter((c) => inPeriod(list.period, c.startsOn, c.endsOn) && matchesText(list.q, c.title));
  const paged = slicePage(filtered, list.page, LIST_PAGE_SIZE);
  return (
    <>
      <PageHeader crumbs={crumbs} title="Contratos" description={scope.active.name} />
      {items.length > 0 ? <ListToolbar basePath="/portal/contracts" list={list} today={todayIsoIn(scope.active.timezone, new Date())} /> : null}
      {items.length > 0 && filtered.length === 0 ? (
        <EmptyState icon={Search} title="Nada encontrado" description="Nada corresponde à busca ou ao período escolhido." />
      ) : items.length === 0 ? (
        <EmptyState icon={FileSignature} title="Nenhum contrato compartilhado" description="Quando a agência compartilhar um contrato com você, ele aparece aqui." />
      ) : (
        <>
        <div className={gridClass(list.view)}>
          {paged.items.map((c) => (
            <Card key={c.id}>
              <CardHeader>
                <CardTitle className="flex flex-wrap items-center gap-2">
                  {c.title} <Badge variant={c.status === "ASSINADO" ? "success" : "outline"}>{STATUS_LABEL[c.status] ?? c.status}</Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-2 text-sm">
                <p>
                  Vigência: {c.startsOn ? formatDay(c.startsOn) : "—"} a {c.endsOn ? formatDay(c.endsOn) : "sem data de fim"}
                </p>
                {c.currentVersion ? (
                  <p>
                    <a href={c.currentVersion.documentUrl} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-4">
                      Abrir o documento (versão {c.currentVersion.number}, {new URL(c.currentVersion.documentUrl).host})
                    </a>
                  </p>
                ) : null}
                {c.status !== "ASSINADO" && c.status !== "ENCERRADO" && c.signingUrl ? (
                  <p>
                    <a href={c.signingUrl} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-4">
                      Assinar o contrato ({new URL(c.signingUrl).host})
                    </a>
                  </p>
                ) : null}
                {c.status === "ASSINADO" ? (
                  <p>
                    Assinado por <strong>{c.signedBy}</strong> em {c.signedOn ? formatDay(c.signedOn) : "—"}.
                  </p>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
        <Pagination basePath="/portal/contracts" page={paged.page} pageSize={LIST_PAGE_SIZE} total={paged.total} q={list.q} params={keptParams(list)} />
        </>
      )}
    </>
  );
}
