import { Download } from "lucide-react";
import Link from "next/link";
import { EmailPreferencesForm } from "@/components/app/email-preferences-form";
import { InstallApp } from "@/components/app/install-app";
import { PushToggle } from "@/components/app/push-toggle";
import { ChangeNameForm, ChangePasswordForm, ThemeChooser } from "@/components/app/profile-forms";
import type { ThemeChoice } from "@/components/app/theme";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

// Conteudo do perfil, compartilhado por /portal/profile e /admin/profile. So dados da PROPRIA pessoa (sessao).
export function ProfileContent({
  user,
  roleLabel,
  themePreference,
  clientName,
  emailPrefs,
  emailAvailable,
  push,
}: {
  user: { name: string; email: string };
  roleLabel: string;
  themePreference: ThemeChoice;
  clientName?: string | null;
  emailPrefs: { emailImmediate: boolean; emailDigest: boolean };
  emailAvailable: boolean;
  /** null no modo suporte: o aparelho do administrador nunca e inscrito em nome da pessoa. */
  push: { publicKey: string | null; userId: string } | null;
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <InstallApp placement="profile" />
      {push ? <PushToggle placement="profile" publicKey={push.publicKey} userId={push.userId} /> : null}
      <Card>
        <CardHeader>
          <CardTitle>Seus dados</CardTitle>
          <CardDescription>Você pode alterar o seu nome. Para trocar o e-mail, fale com o administrador da agência.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="mb-6">
            <ChangeNameForm key={user.name} currentName={user.name} />
          </div>
          <dl className="grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-sm text-muted-foreground">E-mail</dt>
              <dd className="font-medium break-all">{user.email}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">Papel</dt>
              <dd className="font-medium">{roleLabel}</dd>
            </div>
            {clientName ? (
              <div>
                <dt className="text-sm text-muted-foreground">Cliente ativo</dt>
                <dd className="font-medium">{clientName}</dd>
              </div>
            ) : null}
          </dl>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Trocar senha</CardTitle>
          <CardDescription>Ao trocar, os outros aparelhos conectados são desconectados.</CardDescription>
        </CardHeader>
        <CardContent>
          <ChangePasswordForm />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Avisos por e-mail</CardTitle>
          <CardDescription>Os avisos continuam no sino. O e-mail só leva o título e um link para entrar, nunca valores ou conteúdo.</CardDescription>
        </CardHeader>
        <CardContent>
          <EmailPreferencesForm initial={emailPrefs} available={emailAvailable} />
        </CardContent>
      </Card>
      {push ? (
        <Card>
          <CardHeader>
            <CardTitle>Seus dados pessoais</CardTitle>
            <CardDescription>
              Baixe uma cópia do que o Nexo guarda sobre você. Veja também o{" "}
              <Link className="underline underline-offset-4" href="/privacidade">
                aviso de privacidade
              </Link>
              .
            </CardDescription>
          </CardHeader>
          <CardContent>
            <a className={buttonVariants({ variant: "outline" })} href="/api/me/export" download>
              <Download aria-hidden="true" /> Baixar meus dados
            </a>
          </CardContent>
        </Card>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>Tema</CardTitle>
          <CardDescription>A escolha fica salva na sua conta.</CardDescription>
        </CardHeader>
        <CardContent>
          <ThemeChooser preference={themePreference} />
        </CardContent>
      </Card>
    </div>
  );
}
