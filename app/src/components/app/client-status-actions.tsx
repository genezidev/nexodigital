"use client";

import { Archive, MoreHorizontal, PauseCircle, PlayCircle } from "lucide-react";
import { useState } from "react";
import { ConfirmAction } from "@/components/app/confirm-action";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { api } from "@/lib/api/client";

type Target = "ACTIVE" | "SUSPENDED" | "ARCHIVED";

const TEXT: Record<Target, { title: (n: string) => string; description: string; confirm: string; ok: string; destructive: boolean }> = {
  SUSPENDED: {
    title: (n) => `Suspender o cliente "${n}"?`,
    description: "As pessoas deste cliente perdem o acesso na hora. Nada é apagado e você pode reativar quando quiser.",
    confirm: "Suspender cliente",
    ok: "Cliente suspenso.",
    destructive: true,
  },
  ARCHIVED: {
    title: (n) => `Arquivar o cliente "${n}"?`,
    description:
      "O cliente sai do uso diário e as pessoas dele perdem o acesso. Todo o histórico (conteúdos, aprovações e auditoria) é mantido e você pode reativar depois.",
    confirm: "Arquivar cliente",
    ok: "Cliente arquivado.",
    destructive: true,
  },
  ACTIVE: {
    title: (n) => `Reativar o cliente "${n}"?`,
    description: "As pessoas do cliente voltam a ter acesso com os mesmos dados de antes.",
    confirm: "Reativar cliente",
    ok: "Cliente reativado.",
    destructive: false,
  },
};

/** Menu "Ações" do cliente (so ADMIN). Nunca apaga: suspende, arquiva ou reativa, com confirmação e auditoria. */
export function ClientStatusActions({ clientId, name, status }: { clientId: string; name: string; status: string }) {
  const [pending, setPending] = useState<Target | null>(null);
  const t = pending ? TEXT[pending] : null;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline">
            <MoreHorizontal aria-hidden="true" /> Ações
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {status !== "ACTIVE" ? (
            <DropdownMenuItem onSelect={() => setPending("ACTIVE")}>
              <PlayCircle aria-hidden="true" /> Reativar cliente
            </DropdownMenuItem>
          ) : null}
          {status === "ACTIVE" ? (
            <DropdownMenuItem onSelect={() => setPending("SUSPENDED")}>
              <PauseCircle aria-hidden="true" /> Suspender cliente
            </DropdownMenuItem>
          ) : null}
          {status !== "ARCHIVED" ? (
            <DropdownMenuItem variant="destructive" onSelect={() => setPending("ARCHIVED")}>
              <Archive aria-hidden="true" /> Arquivar cliente
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {t && pending ? (
        <ConfirmAction
          open
          onOpenChange={(o) => !o && setPending(null)}
          title={t.title(name)}
          description={t.description}
          confirmLabel={t.confirm}
          successMessage={t.ok}
          destructive={t.destructive}
          action={() => api.setClientStatus(clientId, pending)}
        />
      ) : null}
    </>
  );
}
