import type { Metadata } from "next";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { ReceiptView } from "@/components/fase3/receipt-view";
import { adminHref } from "@/lib/admin-links";
import { getDb } from "@/server/db/client";
import { NotFoundError } from "@/server/errors";
import { receiptOut } from "@/server/http/dto-finance";
import { loadAdminScope, type SearchParams } from "@/server/page-data";
import { isUuid } from "@/server/services/access";
import { loadReceipt } from "@/server/services/finance";

export const metadata: Metadata = { title: "Recibo" };

export default async function AdminReceiptPage({ params, searchParams }: { params: Promise<{ id: string; pay: string }>; searchParams: Promise<SearchParams> }) {
  const loaded = await guarded("/admin/finance", async () => {
    const { id, pay } = await params;
    if (!isUuid(id) || !isUuid(pay)) throw new NotFoundError();
    const scope = await loadAdminScope(await searchParams);
    if (!scope.selected) throw new NotFoundError();
    // loadReceipt exige finance:read (ADMIN ou STAFF com concessao) e a RLS repete.
    const receipt = receiptOut.parse(await loadReceipt(getDb(), scope.selected.ctx, pay));
    return { scope, receipt, invoiceId: id };
  });
  if (!loaded.ok) return loaded.view;
  const { scope, receipt, invoiceId } = loaded.data;
  const sel = scope.selected!;
  return (
    <>
      <div data-no-print>
        <PageHeader
          crumbs={[{ label: "Painel", href: "/admin" }, { label: "Financeiro", href: adminHref("/admin/finance", sel.id) }, { label: "Cobrança", href: adminHref(`/admin/finance/${invoiceId}`, sel.id) }, { label: "Recibo" }]}
          title="Recibo"
          description={sel.name}
        />
      </div>
      <ReceiptView r={receipt} />
    </>
  );
}
