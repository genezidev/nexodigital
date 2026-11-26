"use client";

import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";
import { applyTheme, THEME_EVENT } from "@/components/app/theme";
import { cn } from "@/lib/utils";

/** Alternador claro/escuro das telas publicas (sem conta: vale neste navegador). */
export function PublicThemeToggle({ className }: { className?: string }) {
  // No servidor (e antes de hidratar) o tema e desconhecido: nenhum botao aparece marcado, sem "pisca" de estado errado.
  const resolved = useSyncExternalStore(
    (notify) => {
      window.addEventListener(THEME_EVENT, notify);
      return () => window.removeEventListener(THEME_EVENT, notify);
    },
    () => (document.documentElement.classList.contains("dark") ? "dark" : "light"),
    () => null,
  );
  const item = "flex size-11 items-center justify-center rounded-full text-muted-foreground transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:size-9";
  return (
    <div role="group" aria-label="Tema da tela" className={cn("flex gap-1 rounded-full border bg-card p-1 shadow-xs", className)}>
      <button type="button" onClick={() => applyTheme("LIGHT")} aria-pressed={resolved === "light"} aria-label="Tema claro" className={cn(item, resolved === "light" && "bg-[#0750db] text-white")}>
        <Sun className="size-4" aria-hidden="true" />
      </button>
      <button type="button" onClick={() => applyTheme("DARK")} aria-pressed={resolved === "dark"} aria-label="Tema escuro" className={cn(item, resolved === "dark" && "bg-[#0750db] text-white")}>
        <Moon className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
