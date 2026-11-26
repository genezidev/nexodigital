import type { Metadata } from "next";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { NoActiveClient } from "@/components/app/portal-gate";
import { AccessDenied } from "@/components/app/states";
import { ReceiptView } from "@/components/fase3/receipt-view";
import { can } from "@/server/authorization/permissions";
import { getDb } from "@/server/db/client";
import { NotFoundError } from "@/server/errors";
import { receiptOut } from "@/server/http/dto-finance";
import { loadPortalScope } from "@/server/page-data";
import { isUuid } from "@/server/services/access";
import { loadReceipt } from "@/server/services/finance";

export const metadata: Metadata = { title: "Recibo" };

export default async function PortalReceiptPage({ params }: { params: Promise<{ id: string; pay: string }> }) {
  const loaded = await guarded("/portal/finance", async () => {
    const { id, pay } = await params;
    if (!isUuid(id) || !isUuid(pay)) throw new NotFoundError();
    const scope = await loadPortalScope();
    if (!scope.active || !can(scope.active.ctx, "finance:read")) return { scope, receipt: null, invoiceId: id };
    return { scope, receipt: receiptOut.parse(await loadReceipt(getDb(), scope.active.ctx, pay)), invoiceId: id };
  });
  if (!loaded.ok) return loaded.view;
  const { scope, receipt, invoiceId } = loaded.data;
  const crumbs = [{ label: "Início", href: "/portal" }, { label: "Financeiro", href: "/portal/finance" }, { label: "Cobrança", href: `/portal/finance/${invoiceId}` }, { label: "Recibo" }];
  if (!scope.active) return <NoActiveClient crumbs={crumbs} title="Recibo" />;
  if (!receipt) {
    return (
      <>
        <PageHeader crumbs={crumbs} title="Recibo" />
        <AccessDenied homeHref="/portal" />
      </>
    );
  }
  return (
    <>
      <div data-no-print>
        <PageHeader crumbs={crumbs} title="Recibo" description={scope.active.name} />
      </div>
      <ReceiptView r={receipt} />
    </>
  );
}
