"use client";

import { Smartphone } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { INSTALL_EVENT, installPlatform, type InstallPlatform } from "@/lib/pwa";

// Cartao "Instale o aplicativo" (fase 4.5, lote E). No inicio ("home") aparece so quando ha o que fazer no aparelho e pode ser
// dispensado; no perfil ("profile") fica sempre disponivel. A escolha de dispensar fica so neste navegador.

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

declare global {
  interface Window {
    __nexoInstallPrompt?: InstallPromptEvent | null;
    __nexoInstalled?: boolean;
  }
}

const DISMISSED_KEY = "nexo-install-dismissed";
const STANDALONE_QUERY = "(display-mode: standalone)";

function readDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

function subscribe(onChange: () => void) {
  const media = window.matchMedia(STANDALONE_QUERY);
  media.addEventListener("change", onChange);
  window.addEventListener(INSTALL_EVENT, onChange);
  return () => {
    media.removeEventListener("change", onChange);
    window.removeEventListener(INSTALL_EVENT, onChange);
  };
}

// Texto (e nao objeto) para o React comparar por valor.
function snapshot(): string {
  const standalone = window.matchMedia(STANDALONE_QUERY).matches || (navigator as { standalone?: boolean }).standalone === true;
  if (standalone) return "standalone";
  if (window.__nexoInstalled) return "installed";
  return [window.__nexoInstallPrompt ? "prompt" : "manual", installPlatform(navigator.userAgent, navigator.maxTouchPoints), readDismissed() ? "dismissed" : "open"].join("|");
}

const IOS_STEPS = [
  "Toque em Compartilhar (o quadrado com a seta para cima). Se não aparecer, toque antes nos três pontinhos.",
  "Role a lista e toque em “Adicionar à Tela de Início”.",
  "Toque em “Adicionar”. O ícone da Nexo aparece na tela do aparelho.",
  "Abra pelo ícone e entre com o seu e-mail e senha (na primeira vez ele pede de novo).",
];

function Steps({ platform }: { platform: InstallPlatform }) {
  if (platform === "ios-safari" || platform === "ios-other") {
    return (
      <div className="grid gap-2 text-sm">
        {platform === "ios-other" ? <p className="font-medium">No iPhone, abra este endereço no Safari antes de começar.</p> : null}
        <ol className="list-decimal space-y-1 pl-5">
          {IOS_STEPS.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </div>
    );
  }
  if (platform === "android-in-app") return <p className="text-sm">Abra este endereço no Chrome para instalar o aplicativo.</p>;
  if (platform === "android") return <p className="text-sm">Toque no menu do navegador (três pontinhos) e escolha “Instalar app” ou “Adicionar à tela inicial”.</p>;
  return (
    <p className="text-sm">
      No computador, procure o ícone de instalar na barra de endereço (Chrome ou Edge). No celular, abra este portal pelo aparelho para ver o passo a passo.
    </p>
  );
}

export function InstallApp({ placement }: { placement: "home" | "profile" }) {
  const state = useSyncExternalStore(subscribe, snapshot, () => "server");
  const [showSteps, setShowSteps] = useState(false);
  const home = placement === "home";
  if (state === "server") return null;

  const [mode, platform, dismissed] = state.split("|") as [string, InstallPlatform | undefined, string | undefined];
  const done = mode === "standalone" || mode === "installed";
  if (home && (done || dismissed === "dismissed" || (mode !== "prompt" && platform === "desktop"))) return null;

  async function install() {
    const event = window.__nexoInstallPrompt;
    if (!event) return;
    window.__nexoInstallPrompt = null;
    await event.prompt();
    await event.userChoice;
    window.dispatchEvent(new Event(INSTALL_EVENT));
  }

  function dismiss() {
    try {
      localStorage.setItem(DISMISSED_KEY, "1");
    } catch {
      // Sem armazenamento no navegador o cartao volta na proxima visita; nada se perde.
    }
    window.dispatchEvent(new Event(INSTALL_EVENT));
  }

  const ios = platform === "ios-safari" || platform === "ios-other";
  return (
    <Card data-testid="install-app">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Smartphone className="size-5" aria-hidden />
          {done ? "Aplicativo instalado" : "Instale o aplicativo"}
        </CardTitle>
        <CardDescription>
          {mode === "standalone"
            ? "Você já está usando a Nexo como aplicativo neste aparelho."
            : mode === "installed"
              ? "Pronto. Abra a Nexo pelo ícone criado no aparelho."
              : "Tenha a Nexo com ícone próprio na tela do aparelho, abrindo como um aplicativo, sem loja."}
        </CardDescription>
      </CardHeader>
      {done ? null : (
        <CardContent className="grid gap-4">
          <div className="flex flex-wrap gap-2">
            {mode === "prompt" ? (
              <Button type="button" onClick={install}>
                Instalar aplicativo
              </Button>
            ) : home ? (
              <Button type="button" aria-expanded={showSteps} onClick={() => setShowSteps((v) => !v)}>
                {ios ? "Ver passo a passo no iPhone" : "Ver como instalar"}
              </Button>
            ) : null}
            {home ? (
              <Button type="button" variant="ghost" onClick={dismiss}>
                Agora não
              </Button>
            ) : null}
          </div>
          {mode !== "prompt" && platform && (showSteps || !home) ? <Steps platform={platform} /> : null}
        </CardContent>
      )}
    </Card>
  );
}
