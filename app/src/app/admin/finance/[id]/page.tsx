import type { Metadata } from "next";
import Link from "next/link";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { PurgeDialog } from "@/components/app/purge-dialog";
import { AccessDenied } from "@/components/app/states";
import { InvoiceStatusBadge } from "@/components/app/status-badges";
import { CancelInvoiceButton, EditInvoiceDialog, IssueInvoiceButton, PaymentDialog, ReversePaymentButton } from "@/components/fase3/finance-forms";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { adminHref } from "@/lib/admin-links";
import { formatCents } from "@/lib/formatting/money";
import { PAYMENT_METHOD_LABEL, competenceLabel, formatDay } from "@/lib/labels";
import { can } from "@/server/authorization/permissions";
import { getDb } from "@/server/db/client";
import { isUuid } from "@/server/services/access";
import { NotFoundError } from "@/server/errors";
import { loadAdminScope, type SearchParams } from "@/server/page-data";
import { loadInvoiceDetail } from "@/server/services/finance";

export const metadata: Metadata = { title: "Cobrança" };

export default async function InvoiceDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SearchParams> }) {
  const loaded = await guarded("/admin/finance", async () => {
    const { id } = await params;
    if (!isUuid(id)) throw new NotFoundError();
    const scope = await loadAdminScope(await searchParams);
    if (!scope.selected) throw new NotFoundError();
    const ctx = scope.selected.ctx;
    if (!can(ctx, "finance:read")) return { scope, detail: null, canManage: false };
    const detail = await loadInvoiceDetail(getDb(), ctx, id);
    return { scope, detail, canManage: can(ctx, "finance:manage") };
  });
  if (!loaded.ok) return loaded.view;
  const { scope, detail, canManage } = loaded.data;
  const sel = scope.selected!;
  const crumbs = [{ label: "Painel", href: "/admin" }, { label: "Financeiro", href: adminHref("/admin/finance", sel.id) }, { label: "Cobrança" }];
  if (!detail) {
    return (
      <>
        <PageHeader crumbs={crumbs} title="Cobrança" description={sel.name} />
        <AccessDenied homeHref="/admin" />
      </>
    );
  }
  const inv = detail.invoice;
  const open = inv.storedStatus === "ABERTA";
  const draft = inv.storedStatus === "RASCUNHO";
  const hasNetPayment = inv.paidCents > 0;
  const isAdmin = scope.actor.role === "ADMIN";

  return (
    <>
      <PageHeader
        crumbs={crumbs}
        title={inv.description}
        description={
          <span className="flex flex-wrap items-center gap-2">
            {sel.name} · {competenceLabel(inv.competenceYear, inv.competenceMonth)} <InvoiceStatusBadge status={inv.status} />
          </span>
        }
        actions={
          (canManage && inv.storedStatus !== "CANCELADA") || isAdmin ? (
            <>
              {isAdmin ? <PurgeDialog target={{ kind: "item", item: "invoice", clientId: sel.id, id: inv.id }} label={`Excluir a cobrança ${inv.description}`} redirectTo={adminHref("/admin/finance", sel.id)} /> : null}
              {canManage && inv.storedStatus !== "CANCELADA" ? (
            <>
              {draft ? <IssueInvoiceButton clientId={sel.id} invoiceId={inv.id} description={inv.description} /> : null}
              {open && inv.balanceCents > 0 ? <PaymentDialog clientId={sel.id} invoiceId={inv.id} balanceCents={inv.balanceCents} /> : null}
              <EditInvoiceDialog clientId={sel.id} invoice={inv} internalNote={detail.internalNote} />
              {!hasNetPayment ? <CancelInvoiceButton clientId={sel.id} invoiceId={inv.id} /> : null}
            </>
              ) : null}
            </>
          ) : undefined
        }
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Valores</CardTitle>
            <CardDescription>Dinheiro em reais. A situação “Vencida” é calculada pela data de hoje no fuso do cliente.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div><dt className="text-sm text-muted-foreground">Valor</dt><dd className="text-lg font-semibold">{formatCents(inv.amountCents)}</dd></div>
              <div><dt className="text-sm text-muted-foreground">Pago</dt><dd className="text-lg font-semibold">{formatCents(inv.paidCents)}</dd></div>
              <div><dt className="text-sm text-muted-foreground">Saldo</dt><dd className="text-lg font-semibold">{formatCents(inv.balanceCents)}</dd></div>
              <div><dt className="text-sm text-muted-foreground">Vencimento</dt><dd className="text-lg font-semibold">{formatDay(inv.dueOn)}</dd></div>
              <div>
                <dt className="text-sm text-muted-foreground">PIX</dt>
                <dd className="font-medium">{inv.pixEnabled ? "Oferecido ao cliente" : "Desligado"}</dd>
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <dt className="text-sm text-muted-foreground">Link do boleto</dt>
                <dd className="font-medium break-all">
                  {inv.boletoUrl ? (
                    <a href={inv.boletoUrl} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-4">
                      {new URL(inv.boletoUrl).host} (abre em nova aba)
                    </a>
                  ) : (
                    "Não informado"
                  )}
                </dd>
              </div>
            </dl>
          </CardContent>
        </Card>

        {inv.sharedNote || detail.internalNote ? (
          <Card>
            <CardHeader>
              <CardTitle>Observações</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2">
              {inv.sharedNote ? (
                <div>
                  <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold">Para o cliente <Badge variant="secondary">Visível</Badge></h3>
                  <p className="text-sm whitespace-pre-wrap">{inv.sharedNote}</p>
                </div>
              ) : null}
              {detail.internalNote ? (
                <div>
                  <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold">Interna <Badge variant="outline">Só a agência</Badge></h3>
                  <p className="text-sm whitespace-pre-wrap">{detail.internalNote}</p>
                </div>
              ) : null}
            </CardContent>
          </Card>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle>Pagamentos</CardTitle>
            <CardDescription>Pagamento não se edita nem se apaga: um erro se corrige com estorno, que fica no histórico.</CardDescription>
          </CardHeader>
          <CardContent>
            {detail.payments.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum pagamento registrado.</p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <caption className="sr-only">Pagamentos e estornos desta cobrança</caption>
                  <TableHeader>
                    <TableRow>
                      <TableHead scope="col">Tipo</TableHead>
                      <TableHead scope="col">Data</TableHead>
                      <TableHead scope="col" className="text-right">Valor</TableHead>
                      <TableHead scope="col">Forma</TableHead>
                      <TableHead scope="col">Recibo</TableHead>
                      <TableHead scope="col"><span className="sr-only">Ações</span></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {detail.payments.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell>
                          {p.kind === "PAGAMENTO" ? <Badge variant={p.reversed ? "secondary" : "success"}>{p.reversed ? "Pagamento estornado" : "Pagamento"}</Badge> : <Badge variant="destructive">Estorno</Badge>}
                          {p.reversalReason ? <div className="mt-1 text-xs text-muted-foreground">{p.reversalReason}</div> : null}
                          {p.reference ? <div className="mt-1 text-xs text-muted-foreground">Ref.: {p.reference}</div> : null}
                        </TableCell>
                        <TableCell>{p.paidOn ? formatDay(p.paidOn) : formatDay(p.createdAt)}</TableCell>
                        <TableCell className="text-right tabular-nums">{p.kind === "ESTORNO" ? `− ${formatCents(p.amountCents)}` : formatCents(p.amountCents)}</TableCell>
                        <TableCell>{p.method ? (PAYMENT_METHOD_LABEL[p.method] ?? p.method) : "—"}</TableCell>
                        <TableCell>{p.receipt ?? "—"}</TableCell>
                        <TableCell className="text-right">
                          {p.kind === "PAGAMENTO" ? (
                            <span className="flex justify-end gap-1">
                              <Button asChild variant="ghost" size="sm">
                                <Link href={adminHref(`/admin/finance/${inv.id}/receipt/${p.id}`, sel.id)}>Recibo</Link>
                              </Button>
                              {canManage && !p.reversed && open ? <ReversePaymentButton clientId={sel.id} paymentId={p.id} amountCents={p.amountCents} /> : null}
                            </span>
                          ) : null}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
