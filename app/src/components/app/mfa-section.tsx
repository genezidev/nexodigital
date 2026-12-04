"use client";

import { Loader2, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Field, FormError, PasswordInput, describedBy } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ApiError, api } from "@/lib/api/client";

type Mode = { step: "idle" } | { step: "password" } | { step: "scan"; qr: string; secret: string } | { step: "codes"; codes: string[] } | { step: "renew" } | { step: "disable" };

const message = (error: unknown) => (error instanceof ApiError ? error.message : "Não foi possível concluir. Tente novamente.");

/** Segundo fator da propria conta de ADMIN (spec 0009): ativar, ver os codigos uma vez, renovar e desativar. */
export function MfaSection({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>({ step: "idle" });
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function go(next: Mode) {
    setMode(next);
    setPassword("");
    setCode("");
    setError(null);
  }

  async function run(event: FormEvent, action: () => Promise<void>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (failure) {
      setError(message(failure));
      setCode("");
    } finally {
      setBusy(false);
    }
  }

  const passwordField = (
    <Field id="mfa-password" label="Sua senha">
      <PasswordInput id="mfa-password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
    </Field>
  );
  const codeField = (label: string, hint: string) => (
    <Field id="mfa-code" label={label} hint={hint}>
      <Input id="mfa-code" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} maxLength={32} aria-describedby={describedBy("mfa-code", undefined, hint)} />
    </Field>
  );
  const actions = (label: string, ready: boolean, destructive = false) => (
    <div className="flex flex-wrap gap-3">
      <Button type="submit" variant={destructive ? "destructive" : "default"} disabled={busy || !ready}>
        {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
        {label}
      </Button>
      <Button type="button" variant="ghost" disabled={busy} onClick={() => go({ step: "idle" })}>
        Cancelar
      </Button>
    </div>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="size-5" aria-hidden="true" />
          Segundo fator de login
        </CardTitle>
        <CardDescription>
          {enabled
            ? "Ativo: além da senha, o sistema pede o código do aplicativo autenticador."
            : "Desativado: sua conta de administrador está protegida só pela senha. Você vai precisar de um aplicativo autenticador no celular (Google Authenticator, Microsoft Authenticator ou similar)."}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex max-w-xl flex-col gap-4">
        <FormError message={error} />

        {mode.step === "idle" ? (
          <div className="flex flex-wrap gap-3">
            {enabled ? (
              <>
                <Button variant="outline" onClick={() => go({ step: "renew" })}>
                  Gerar novos códigos de recuperação
                </Button>
                <Button variant="outline" onClick={() => go({ step: "disable" })}>
                  Desativar
                </Button>
              </>
            ) : (
              <Button onClick={() => go({ step: "password" })}>Ativar segundo fator</Button>
            )}
          </div>
        ) : null}

        {mode.step === "password" ? (
          <form
            noValidate
            aria-label="Ativar segundo fator"
            className="flex flex-col gap-4"
            onSubmit={(e) =>
              run(e, async () => {
                const r = await api.mfaSetup({ password });
                go({ step: "scan", ...r });
              })
            }
          >
            {passwordField}
            {actions("Continuar", password.length > 0)}
          </form>
        ) : null}

        {mode.step === "scan" ? (
          <form
            noValidate
            aria-label="Confirmar o aplicativo"
            className="flex flex-col gap-4"
            onSubmit={(e) =>
              run(e, async () => {
                const r = await api.mfaConfirm({ code: code.replace(/\s/g, "") });
                go({ step: "codes", codes: r.backupCodes });
              })
            }
          >
            <p className="text-sm">No aplicativo autenticador, adicione uma conta e leia este QR.</p>
            {/* Imagem gerada pelo proprio servidor (data URL): nada sai para outro servico. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={mode.qr} alt="QR para o aplicativo autenticador" width={240} height={240} className="rounded-md border bg-white p-2" />
            <p className="text-sm">
              Não consegue ler? Digite esta chave no aplicativo:
              <code className="mt-1 block font-mono text-base break-all">{mode.secret}</code>
            </p>
            {codeField("Código do aplicativo", "Os 6 dígitos que aparecem agora. A ativação só vale depois dele.")}
            {actions("Confirmar e ativar", code.trim().length >= 6)}
          </form>
        ) : null}

        {mode.step === "codes" ? (
          <div className="flex flex-col gap-4">
            <p className="text-sm font-semibold">Guarde estes códigos agora. Eles não aparecem de novo.</p>
            <p className="text-sm">Cada um entra uma vez, se você ficar sem o celular. Guarde fora dele (gerenciador de senhas ou papel).</p>
            <ul aria-label="Códigos de recuperação" className="grid grid-cols-2 gap-2 font-mono text-base">
              {mode.codes.map((item) => (
                <li key={item} className="rounded-md border px-3 py-2 text-center">
                  {item}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-3">
              <Button
                variant="outline"
                onClick={() => {
                  void navigator.clipboard.writeText(mode.codes.join("\n")).then(
                    () => toast.success("Códigos copiados."),
                    () => toast.error("Não foi possível copiar. Anote os códigos."),
                  );
                }}
              >
                Copiar códigos
              </Button>
              <Button
                onClick={() => {
                  go({ step: "idle" });
                  router.refresh();
                }}
              >
                Já guardei os códigos
              </Button>
            </div>
          </div>
        ) : null}

        {mode.step === "renew" ? (
          <form
            noValidate
            aria-label="Gerar novos códigos"
            className="flex flex-col gap-4"
            onSubmit={(e) =>
              run(e, async () => {
                const r = await api.mfaBackupCodes({ password, code: code.replace(/\s/g, "") });
                go({ step: "codes", codes: r.backupCodes });
              })
            }
          >
            <p className="text-sm">Os códigos antigos deixam de valer.</p>
            {passwordField}
            {codeField("Código do aplicativo", "Os 6 dígitos que aparecem agora.")}
            {actions("Gerar novos códigos", password.length > 0 && code.trim().length >= 6)}
          </form>
        ) : null}

        {mode.step === "disable" ? (
          <form
            noValidate
            aria-label="Desativar segundo fator"
            className="flex flex-col gap-4"
            onSubmit={(e) =>
              run(e, async () => {
                await api.mfaDisable({ password, code: code.trim() });
                toast.success("Segundo fator desativado.");
                go({ step: "idle" });
                router.refresh();
              })
            }
          >
            {passwordField}
            {codeField("Código", "Do aplicativo, ou um código de recuperação.")}
            {actions("Desativar o segundo fator", password.length > 0 && code.trim().length >= 6, true)}
          </form>
        ) : null}
      </CardContent>
    </Card>
  );
}
