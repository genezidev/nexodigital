// Instalacao do aplicativo (fase 4.5, lote E): cada aparelho tem um caminho diferente. So o texto do guia depende disto;
// nenhuma decisao de acesso usa o navegador.
export type InstallPlatform = "ios-safari" | "ios-other" | "android" | "android-in-app" | "desktop";

const IN_APP = /Instagram|FBAN|FBAV|FB_IAB|Line\//;

export function installPlatform(userAgent: string, maxTouchPoints: number): InstallPlatform {
  // O iPad se apresenta como Mac; o que o distingue e a tela de toque.
  const ios = /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
  if (ios) return IN_APP.test(userAgent) || /CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(userAgent) ? "ios-other" : "ios-safari";
  if (/Android/.test(userAgent)) return IN_APP.test(userAgent) || /; wv\)/.test(userAgent) ? "android-in-app" : "android";
  return "desktop";
}

export const INSTALL_EVENT = "nexo-install";

// Roda antes da hidratacao: o navegador pode oferecer a instalacao antes de a tela estar pronta para ouvir.
export const INSTALL_BOOT_SCRIPT = `(function(){var n=function(){window.dispatchEvent(new Event("${INSTALL_EVENT}"))};window.addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.__nexoInstallPrompt=e;n()});window.addEventListener("appinstalled",function(){window.__nexoInstallPrompt=null;window.__nexoInstalled=true;n()})})()`;
