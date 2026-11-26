import type { Metadata } from "next";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { AccessDenied } from "@/components/app/states";
import { AgencySettingsForm } from "@/components/fase3/finance-forms";
import { getDb } from "@/server/db/client";
import { requireStaffPageActor } from "@/server/page-session";
import { loadAgencySettings } from "@/server/services/finance";

export const metadata: Metadata = { title: "Configurações" };

// So o ADMIN: dados do recebedor (recibo) e chave PIX. Trocar a chave PIX e a acao mais sensivel do financeiro.
export default async function SettingsPage() {
  const loaded = await guarded("/admin", async () => {
    const actor = await requireStaffPageActor();
    if (actor.role !== "ADMIN") return { allowed: false as const };
    return { allowed: true as const, settings: await loadAgencySettings(getDb(), actor) };
  });
  if (!loaded.ok) return loaded.view;
  const crumbs = [{ label: "Painel", href: "/admin" }, { label: "Configurações" }];
  if (!loaded.data.allowed) {
    return (
      <>
        <PageHeader crumbs={crumbs} title="Configurações" />
        <AccessDenied homeHref="/admin" />
      </>
    );
  }
  return (
    <>
      <PageHeader crumbs={crumbs} title="Configurações" description="Dados da agência para recibos e pagamento por PIX." />
      <AgencySettingsForm initial={loaded.data.settings} />
    </>
  );
}
