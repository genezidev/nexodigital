import { Wallet, Search } from "lucide-react";
import type { Metadata } from "next";
import { ListToolbar, keptParams } from "@/components/app/list-toolbar";
import { parseListParams } from "@/lib/list-view";
import Link from "next/link";
import { guarded } from "@/components/app/page-error";
import { Pagination } from "@/components/app/pagination";
import { PageHeader } from "@/components/app/page-header";
import { NoActiveClient } from "@/components/app/portal-gate";
import { AccessDenied, EmptyState } from "@/components/app/states";
import { InvoiceStatusBadge } from "@/components/app/status-badges";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatCents } from "@/lib/formatting/money";
import { competenceLabel, formatDay, todayIsoIn } from "@/lib/labels";
import { can } from "@/server/authorization/permissions";
import { getDb } from "@/server/db/client";
import { invoiceOut } from "@/server/http/dto-finance";
import { loadPortalScope, one, type SearchParams } from "@/server/page-data";
import { loadInvoices } from "@/server/services/finance";

export const metadata: Metadata = { title: "Financeiro" };

const crumbs = [{ label: "Início", href: "/portal" }, { label: "Financeiro" }];
const PAGE_SIZE = 20;

// Financeiro do dono do cliente: so cobranca emitida (a RLS esconde rascunho). Colaborador nunca chega aqui: o servico
// recusa (finance:read) e o menu nem mostra a entrada.
export default async function PortalFinancePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const sp = await searchParams;
  const filters = parseListParams((k) => one(sp, k));
  const loaded = await guarded("/portal", async () => {
    const scope = await loadPortalScope();
    if (!scope.active) return { scope, allowed: false, list: null, page: 1 };
    if (!can(scope.active.ctx, "finance:read")) return { scope, allowed: false, list: null, page: 1 };
    const page = Math.min(Math.max(Number(one(sp, "page")) || 1, 1), 100_000);
    const list = await loadInvoices(getDb(), scope.active.ctx, { page, pageSize: PAGE_SIZE, q: filters.q, from: filters.period.from, to: filters.period.to });
    return { scope, allowed: true, list: { items: list.items.map((i) => invoiceOut.parse(i)), total: list.total }, page };
  });
  if (!loaded.ok) return loaded.view;
  const { scope, allowed, list, page } = loaded.data;
  if (!scope.active) return <NoActiveClient crumbs={crumbs} title="Financeiro" />;
  if (!allowed || !list) {
    return (
      <>
        <PageHeader crumbs={crumbs} title="Financeiro" />
        <AccessDenied homeHref="/portal" />
      </>
    );
  }
  return (
    <>
      <PageHeader crumbs={crumbs} title="Financeiro" description={scope.active.name} />
      <ListToolbar basePath="/portal/finance" list={filters} today={todayIsoIn(scope.active.timezone, new Date())} views={false} searchLabel="Buscar cobrança" />
      {list.items.length === 0 && (filters.q || filters.period.mode !== "tudo") ? (
        <EmptyState icon={Search} title="Nada encontrado" description="Nada corresponde à busca ou ao período escolhido." />
      ) : list.items.length === 0 ? (
        <EmptyState icon={Wallet} title="Nenhuma cobrança por aqui" description="Quando a agência emitir uma cobrança, ela aparece aqui com o valor, o vencimento e as formas de pagamento." />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <Table>
            <caption className="sr-only">Cobranças</caption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Cobrança</TableHead>
                <TableHead scope="col">Vencimento</TableHead>
                <TableHead scope="col" className="text-right">Valor</TableHead>
                <TableHead scope="col" className="text-right">Saldo</TableHead>
                <TableHead scope="col">Situação</TableHead>
                <TableHead scope="col"><span className="sr-only">Abrir</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.items.map((i) => (
                <TableRow key={i.id}>
                  <TableCell>
                    <div className="font-medium">{i.description}</div>
                    <div className="text-xs text-muted-foreground">{competenceLabel(i.competenceYear, i.competenceMonth)}</div>
                  </TableCell>
                  <TableCell>{formatDay(i.dueOn)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatCents(i.amountCents)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatCents(i.balanceCents)}</TableCell>
                  <TableCell>
                    <InvoiceStatusBadge status={i.status} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Button asChild variant="outline" size="sm">
                      <Link href={`/portal/finance/${i.id}`} aria-label={`Abrir a cobrança ${i.description}`}>
                        Abrir
                      </Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <Pagination basePath="/portal/finance" page={page} pageSize={PAGE_SIZE} total={list.total} q={filters.q} params={keptParams(filters)} />
    </>
  );
}
