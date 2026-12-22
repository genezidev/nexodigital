"use client";

import { useEffect } from "react";

/** Guarda o ciclo escolhido por cliente (cookie so de interface, sem dado pessoal), para a tela voltar nele. */
export function RememberCycle({ cookie, value }: { cookie: string; value: string }) {
  useEffect(() => {
    document.cookie = `${cookie}=${encodeURIComponent(value)}; path=/; max-age=31536000; samesite=lax`;
  }, [cookie, value]);
  return null;
}
