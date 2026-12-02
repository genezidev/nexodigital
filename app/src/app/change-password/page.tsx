import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/app/auth-card";
import { ForcedPasswordForm } from "@/components/app/forced-password-form";
import { getPageActor, homeFor } from "@/server/page-session";

export const metadata: Metadata = { title: "Crie a sua senha" };

// So para quem entrou com senha temporaria; todas as outras paginas e rotas mandam para ca ate a troca.
export default async function ChangePasswordPage() {
  const actor = await getPageActor();
  if (!actor) redirect("/login");
  if (!actor.mustChangePassword) redirect(homeFor(actor.role));
  return (
    <AuthCard title="Crie a sua senha" description={`Você entrou como ${actor.email} com uma senha temporária. Para continuar, escolha a sua.`}>
      <ForcedPasswordForm expired={actor.tempPasswordExpired} />
    </AuthCard>
  );
}
