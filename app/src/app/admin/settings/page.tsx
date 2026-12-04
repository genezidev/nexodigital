import type { Metadata } from "next";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { AccessDenied } from "@/components/app/states";
import { MfaSection } from "@/components/app/mfa-section";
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
    return { allowed: true as const, settings: await loadAgencySettings(getDb(), actor), twoFactorEnabled: actor.twoFactorEnabled };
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
      <PageHeader crumbs={crumbs} title="Configurações" description="Segurança da sua conta e dados da agência para recibos e PIX." />
      <div className="flex flex-col gap-8">
        <MfaSection enabled={loaded.data.twoFactorEnabled} />
        <AgencySettingsForm initial={loaded.data.settings} />
      </div>
    </>
  );
}
