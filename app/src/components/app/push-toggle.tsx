"use client";

import { BellRing } from "lucide-react";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ApiError } from "@/lib/api/client";
import { installPlatform } from "@/lib/pwa";
import { disablePush, enablePush, isPushOn, PUSH_EVENT, pushSupported, resyncPush } from "@/lib/push-client";

// "Notificacoes no aparelho" (spec 0006). No inicio so aparece para quem ainda nao decidiu e pode ativar; no perfil fica sempre.

const DISMISSED_KEY = "nexo-push-dismissed";
type Device = "server" | "ok" | "ios-install" | "unsupported";

function device(): Device {
  const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
  const platform = installPlatform(navigator.userAgent, navigator.maxTouchPoints);
  // No iPhone e no iPad o push so existe no app instalado na tela de inicio.
  if ((platform === "ios-safari" || platform === "ios-other") && !standalone) return "ios-install";
  return pushSupported() ? "ok" : "unsupported";
}

const noop = () => () => undefined;

function readDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function PushToggle({ placement, publicKey, userId }: { placement: "home" | "profile"; publicKey: string | null; userId: string }) {
  const kind = useSyncExternalStore<Device>(noop, device, () => "server");
  const [on, setOn] = useState<boolean | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const home = placement === "home";

  const refresh = useCallback(async () => {
    const active = kind === "ok" && (await isPushOn(userId).catch(() => false));
    setOn(active);
    setBlocked(kind === "ok" && Notification.permission === "denied");
    setDismissed(readDismissed());
  }, [kind, userId]);

  useEffect(() => {
    if (kind === "server") return;
    const update = () => void refresh();
    update();
    window.addEventListener(PUSH_EVENT, update);
    return () => window.removeEventListener(PUSH_EVENT, update);
  }, [kind, refresh]);

  if (kind === "server" || on === null) return null;
  if (home && (!publicKey || kind !== "ok" || on || blocked || dismissed)) return null;

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Não foi possível alterar as notificações neste aparelho.");
    } finally {
      setBusy(false);
      await refresh();
    }
  }

  const activate = () =>
    run(async () => {
      if ((await enablePush(publicKey!, userId)) === "on") toast.success("Notificações ativadas neste aparelho.");
      else toast.error("O navegador não liberou as notificações.");
    });

  function dismiss() {
    try {
      localStorage.setItem(DISMISSED_KEY, "1");
    } catch {
      // Sem armazenamento o cartao volta na proxima visita.
    }
    setDismissed(true);
  }

  const message = !publicKey
    ? "As notificações no aparelho ainda não estão disponíveis."
    : kind === "ios-install"
      ? "No iPhone e no iPad, instale primeiro o aplicativo na tela de início (passo a passo acima) e abra por lá."
      : kind === "unsupported"
        ? "Este navegador não oferece notificações. Use o Chrome, o Edge, o Firefox ou o Safari atualizado."
        : blocked
          ? "As notificações estão bloqueadas neste navegador. Libere nas configurações do site e volte aqui."
          : on
            ? "Ativadas neste aparelho. Os avisos do sino chegam aqui também."
            : "Receba lembretes e avisos na tela deste aparelho, mesmo com a Nexo fechada.";

  return (
    <Card data-testid="push-toggle">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <BellRing className="size-5" aria-hidden="true" />
          Notificações no aparelho
        </CardTitle>
        <CardDescription>{message}</CardDescription>
      </CardHeader>
      {publicKey && kind === "ok" && !blocked ? (
        <CardContent className="flex flex-wrap gap-2">
          {on ? (
            <Button type="button" variant="outline" disabled={busy} onClick={() => void run(disablePush)}>
              Desativar neste aparelho
            </Button>
          ) : (
            <Button type="button" disabled={busy} onClick={() => void activate()}>
              Ativar notificações
            </Button>
          )}
          {home ? (
            <Button type="button" variant="ghost" onClick={dismiss}>
              Agora não
            </Button>
          ) : null}
        </CardContent>
      ) : null}
    </Card>
  );
}

/** Roda uma vez ao abrir o app: devolve a inscricao deste aparelho a sessao atual. */
export function PushSync({ userId }: { userId: string }) {
  useEffect(() => {
    void resyncPush(userId).catch(() => undefined);
  }, [userId]);
  return null;
}
