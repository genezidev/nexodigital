import { ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import QRCode from "qrcode";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { NoActiveClient } from "@/components/app/portal-gate";
import { AccessDenied } from "@/components/app/states";
import { InvoiceStatusBadge } from "@/components/app/status-badges";
import { PixPanel } from "@/components/fase3/pix-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatCents } from "@/lib/formatting/money";
import { PAYMENT_METHOD_LABEL, competenceLabel, formatDay } from "@/lib/labels";
import { can } from "@/server/authorization/permissions";
import { getDb } from "@/server/db/client";
import { NotFoundError } from "@/server/errors";
import { invoiceDetailPortalOut, pixOut } from "@/server/http/dto-finance";
import { loadPortalScope } from "@/server/page-data";
import { isUuid } from "@/server/services/access";
import { loadInvoiceDetail, loadInvoicePix } from "@/server/services/finance";

export const metadata: Metadata = { title: "Cobrança" };

const crumbs = [{ label: "Início", href: "/portal" }, { label: "Financeiro", href: "/portal/finance" }, { label: "Cobrança" }];

// Detalhe para o dono: valor, vencimento, saldo, boleto (link externo) e PIX (copia e cola + QR). Sem observacao interna
// (o esquema de saida do portal nem tem o campo) e sem nada de outro cliente (a RLS responde "nao encontrada").
export default async function PortalInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const loaded = await guarded("/portal/finance", async () => {
    const { id } = await params;
    if (!isUuid(id)) throw new NotFoundError();
    const scope = await loadPortalScope();
    if (!scope.active || !can(scope.active.ctx, "finance:read")) return { scope, detail: null, pix: null, qr: null };
    const detail = invoiceDetailPortalOut.parse(await loadInvoiceDetail(getDb(), scope.active.ctx, id));
    const rawPix = await loadInvoicePix(getDb(), scope.active.ctx, id);
    const pix = rawPix ? pixOut.parse(rawPix) : null;
    const qr = pix ? await QRCode.toDataURL(pix.code, { margin: 1, width: 240, errorCorrectionLevel: "M" }) : null;
    return { scope, detail, pix, qr };
  });
  if (!loaded.ok) return loaded.view;
  const { scope, detail, pix, qr } = loaded.data;
  if (!scope.active) return <NoActiveClient crumbs={crumbs} title="Cobrança" />;
  if (!detail) {
    return (
      <>
        <PageHeader crumbs={crumbs} title="Cobrança" />
        <AccessDenied homeHref="/portal" />
      </>
    );
  }
  const inv = detail.invoice;
  const canPay = inv.storedStatus === "ABERTA" && inv.balanceCents > 0;
  return (
    <>
      <PageHeader
        crumbs={crumbs}
        title={inv.description}
        description={
          <span className="flex flex-wrap items-center gap-2">
            {competenceLabel(inv.competenceYear, inv.competenceMonth)} <InvoiceStatusBadge status={inv.status} />
          </span>
        }
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Resumo</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div><dt className="text-sm text-muted-foreground">Valor</dt><dd className="text-lg font-semibold">{formatCents(inv.amountCents)}</dd></div>
              <div><dt className="text-sm text-muted-foreground">Já pago</dt><dd className="text-lg font-semibold">{formatCents(inv.paidCents)}</dd></div>
              <div><dt className="text-sm text-muted-foreground">Saldo</dt><dd className="text-lg font-semibold">{formatCents(inv.balanceCents)}</dd></div>
              <div><dt className="text-sm text-muted-foreground">Vencimento</dt><dd className="text-lg font-semibold">{formatDay(inv.dueOn)}</dd></div>
            </dl>
            {inv.sharedNote ? <p className="mt-4 text-sm whitespace-pre-wrap">{inv.sharedNote}</p> : null}
          </CardContent>
        </Card>

        {canPay ? (
          <Card>
            <CardHeader>
              <CardTitle>Como pagar</CardTitle>
              <CardDescription>Depois de pagar, a agência confere e registra o pagamento aqui. Isso pode levar um tempo.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-6">
              {inv.boletoUrl ? (
                <div>
                  <h3 className="mb-2 text-base font-semibold">Boleto</h3>
                  <Button asChild>
                    <a href={inv.boletoUrl} target="_blank" rel="noopener noreferrer">
                      <ExternalLink aria-hidden="true" /> Abrir o boleto
                    </a>
                  </Button>
                  <p className="mt-2 text-xs text-muted-foreground">Abre em uma nova aba, em {new URL(inv.boletoUrl).host}. Confira o endereço antes de pagar.</p>
                </div>
              ) : null}
              {pix && qr ? (
                <div>
                  <h3 className="mb-2 text-base font-semibold">PIX</h3>
                  <PixPanel code={pix.code} qrDataUrl={qr} amountCents={pix.amountCents} beneficiary={pix.beneficiary} />
                </div>
              ) : null}
              {!inv.boletoUrl && !pix ? <p className="text-sm text-muted-foreground">A agência ainda não informou uma forma de pagamento. Fale com ela.</p> : null}
            </CardContent>
          </Card>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle>Pagamentos</CardTitle>
          </CardHeader>
          <CardContent>
            {detail.payments.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum pagamento registrado até agora.</p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <caption className="sr-only">Pagamentos desta cobrança</caption>
                  <TableHeader>
                    <TableRow>
                      <TableHead scope="col">Tipo</TableHead>
                      <TableHead scope="col">Data</TableHead>
                      <TableHead scope="col" className="text-right">Valor</TableHead>
                      <TableHead scope="col">Forma</TableHead>
                      <TableHead scope="col"><span className="sr-only">Recibo</span></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {detail.payments.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell>{p.kind === "PAGAMENTO" ? <Badge variant={p.reversed ? "secondary" : "success"}>{p.reversed ? "Pagamento estornado" : "Pagamento"}</Badge> : <Badge variant="destructive">Estorno</Badge>}</TableCell>
                        <TableCell>{p.paidOn ? formatDay(p.paidOn) : formatDay(p.createdAt)}</TableCell>
                        <TableCell className="text-right tabular-nums">{p.kind === "ESTORNO" ? `− ${formatCents(p.amountCents)}` : formatCents(p.amountCents)}</TableCell>
                        <TableCell>{p.method ? (PAYMENT_METHOD_LABEL[p.method] ?? p.method) : "—"}</TableCell>
                        <TableCell className="text-right">
                          {p.kind === "PAGAMENTO" ? (
                            <Button asChild variant="ghost" size="sm">
                              <Link href={`/portal/finance/${inv.id}/receipt/${p.id}`}>Recibo {p.receipt ?? ""}</Link>
                            </Button>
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
