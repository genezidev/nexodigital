import type { Metadata } from "next";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { ProfileContent } from "@/components/app/profile-content";
import { ROLE_LABEL } from "@/lib/schemas";
import { isEmailDeliveryAvailable } from "@/server/config/email";
import { getDb } from "@/server/db/client";
import { getMyClients, requireClientPageActor } from "@/server/page-session";
import { getEmailPreferences } from "@/server/services/preferences";
import { pushPublicKey } from "@/server/services/push";

export const metadata: Metadata = { title: "Perfil" };

export default async function PortalProfilePage() {
  const loaded = await guarded("/", async () => {
    const actor = await requireClientPageActor();
    const clients = await getMyClients(actor.userId);
    const active = clients.find((c) => c.id === actor.activeClientId) ?? null;
    return { actor, active, emailPrefs: await getEmailPreferences(getDb(), actor.userId) };
  });
  if (!loaded.ok) return loaded.view;
  const { actor, active, emailPrefs } = loaded.data;

  return (
    <>
      <PageHeader crumbs={[{ label: "Início", href: "/portal" }, { label: "Perfil" }]} title="Perfil" description="Seus dados, senha e preferências." />
      <ProfileContent
        user={actor}
        roleLabel={active ? ROLE_LABEL[active.role] : "Cliente"}
        themePreference={actor.themePreference}
        clientName={active?.name ?? null}
        emailPrefs={emailPrefs}
        emailAvailable={isEmailDeliveryAvailable()}
        push={actor.support ? null : { publicKey: pushPublicKey(), userId: actor.userId }}
      />
    </>
  );
}
