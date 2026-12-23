import { Wallet, Search } from "lucide-react";
import type { Metadata } from "next";
import { ListToolbar, keptParams } from "@/components/app/list-toolbar";
import { parseListParams } from "@/lib/list-view";
import Link from "next/link";
import { ClientScopeBar, NoClientSelected } from "@/components/app/client-scope-bar";
import { guarded } from "@/components/app/page-error";
import { Pagination } from "@/components/app/pagination";
import { PageHeader } from "@/components/app/page-header";
import { AccessDenied, EmptyState } from "@/components/app/states";
import { InvoiceStatusBadge } from "@/components/app/status-badges";
import { MonthlyInvoiceDialog, NewInvoiceDialog } from "@/components/fase3/finance-forms";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { adminHref } from "@/lib/admin-links";
import { formatCents } from "@/lib/formatting/money";
import { competenceLabel, formatDay, todayIsoIn } from "@/lib/labels";
import { can } from "@/server/authorization/permissions";
import { getDb } from "@/server/db/client";
import { loadAdminScope, one, type SearchParams } from "@/server/page-data";
import { loadFinanceOverview, loadInvoices, type FinanceOverview } from "@/server/services/finance";
import { pageSubscriptionsFor } from "@/server/services/queries";

export const metadata: Metadata = { title: "Financeiro" };

const PAGE_SIZE = 20;

// Financeiro do cliente escolhido (agencia). Quem nao tem finance:read neste cliente (STAFF sem concessao) recebe a tela
// de acesso negado: o servico e o banco repetem a recusa; esta tela nunca e a unica barreira.
export default async function FinancePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const sp = await searchParams;
  const filters = parseListParams((k) => one(sp, k));
  const loaded = await guarded("/admin", async () => {
    const scope = await loadAdminScope(sp);
    if (!scope.selected) return { scope, denied: false, list: null, subs: [], canManage: false, page: 1, overview: scope.isAdmin ? await loadFinanceOverview(getDb(), scope.actor) : (null as FinanceOverview | null) };
    const ctx = scope.selected.ctx;
    if (!can(ctx, "finance:read")) return { scope, denied: true, list: null, subs: [], canManage: false, page: 1, overview: null as FinanceOverview | null };
    const page = Math.min(Math.max(Number(one(sp, "page")) || 1, 1), 100_000);
    const list = await loadInvoices(getDb(), ctx, { page, pageSize: PAGE_SIZE, q: filters.q, from: filters.period.from, to: filters.period.to });
    const canManage = can(ctx, "finance:manage");
    const subs = canManage ? (await pageSubscriptionsFor(getDb(), ctx, { page: 1, pageSize: 50, dir: "desc" })).items.filter((s) => s.status === "ATIVA").map((s) => ({ id: s.id, planName: s.planName })) : [];
    return { scope, denied: false, list, subs, canManage, page, overview: null as FinanceOverview | null };
  });
  if (!loaded.ok) return loaded.view;
  const { scope, denied, list, subs, canManage, page, overview } = loaded.data;
  const sel = scope.selected;
  const crumbs = [{ label: "Painel", href: "/admin" }, { label: "Financeiro" }];

  if (!sel) {
    return (
      <>
        <PageHeader crumbs={crumbs} title="Financeiro" description="Cobranças, pagamentos e recibos de cada cliente." />
        {overview ? (
          <section aria-label="Resumo financeiro da agência" className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader>
                <CardDescription>Receita contratada (mensalidades ativas)</CardDescription>
                <CardTitle className="text-2xl tabular-nums" data-testid="kpi-contracted">{formatCents(overview.contractedCents)}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">Soma das assinaturas ativas. Não é dinheiro recebido.</CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardDescription>Recebido em {overview.monthLabel}</CardDescription>
                <CardTitle className="text-2xl tabular-nums" data-testid="kpi-received">{formatCents(overview.receivedMonthCents)}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">Pagamentos com data neste mês, sem os estornados.</CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardDescription>Vencidas</CardDescription>
                <CardTitle className="text-2xl tabular-nums" data-testid="kpi-overdue">{formatCents(overview.overdueBalanceCents)}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">{overview.overdueCount} cobrança(s) com saldo e vencimento passado.</CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardDescription>A vencer em 7 dias</CardDescription>
                <CardTitle className="text-2xl tabular-nums" data-testid="kpi-soon">{formatCents(overview.dueSoonBalanceCents)}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">{overview.dueSoonCount} cobrança(s) com saldo a receber.</CardContent>
            </Card>
          </section>
        ) : null}
        <ClientScopeBar action="/admin/finance" clients={scope.clients} />
        <NoClientSelected />
      </>
    );
  }
  if (denied || !list) {
    return (
      <>
        <PageHeader crumbs={crumbs} title="Financeiro" description={sel.name} />
        <ClientScopeBar action="/admin/finance" clients={scope.clients} selectedId={sel.id} />
        <AccessDenied homeHref="/admin" />
      </>
    );
  }

  return (
    <>
      <PageHeader
        crumbs={crumbs}
        title="Financeiro"
        description={sel.name}
        actions={
          canManage ? (
            <>
              <MonthlyInvoiceDialog clientId={sel.id} subscriptions={subs} />
              <NewInvoiceDialog clientId={sel.id} />
            </>
          ) : undefined
        }
      />
      <ClientScopeBar action="/admin/finance" clients={scope.clients} selectedId={sel.id} />
      <ListToolbar basePath="/admin/finance" list={filters} clientId={sel.id} today={todayIsoIn(sel.timezone, new Date())} views={false} searchLabel="Buscar cobrança" />
      {list.items.length === 0 && (filters.q || filters.period.mode !== "tudo") ? (
        <EmptyState icon={Search} title="Nada encontrado" description="Nada corresponde à busca ou ao período escolhido." />
      ) : list.items.length === 0 ? (
        <EmptyState icon={Wallet} title="Nenhuma cobrança ainda" description={canManage ? "Crie uma cobrança avulsa ou gere a mensalidade da assinatura." : "Quando houver cobranças deste cliente, elas aparecem aqui."} />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <Table>
            <caption className="sr-only">Cobranças de {sel.name}</caption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Cobrança</TableHead>
                <TableHead scope="col">Vencimento</TableHead>
                <TableHead scope="col" className="text-right">Valor</TableHead>
                <TableHead scope="col" className="hidden text-right md:table-cell">Pago</TableHead>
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
                  <TableCell className="hidden text-right tabular-nums md:table-cell">{formatCents(i.paidCents)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatCents(i.balanceCents)}</TableCell>
                  <TableCell>
                    <InvoiceStatusBadge status={i.status} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Button asChild variant="outline" size="sm">
                      <Link href={adminHref(`/admin/finance/${i.id}`, sel.id)} aria-label={`Abrir a cobrança ${i.description}`}>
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
      <Pagination basePath="/admin/finance" page={page} pageSize={PAGE_SIZE} total={list.total} q={filters.q} params={keptParams(filters, sel.id)} />
    </>
  );
}
