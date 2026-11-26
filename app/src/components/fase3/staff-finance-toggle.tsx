"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api/client";

/** ADMIN concede ou retira do STAFF a LEITURA do financeiro deste cliente. Escrita nunca e concedivel. */
export function StaffFinanceToggle({ clientId, memberId, name, allowed }: { clientId: string; memberId: string; name: string; allowed: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function toggle() {
    setBusy(true);
    try {
      await api.setStaffFinanceAccess(clientId, memberId, !allowed);
      toast.success(allowed ? `${name} não vê mais o financeiro deste cliente.` : `${name} agora pode ler o financeiro deste cliente.`);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Não foi possível alterar o acesso.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Button variant={allowed ? "outline" : "default"} size="sm" disabled={busy} onClick={() => void toggle()} aria-label={`${allowed ? "Retirar" : "Permitir"} o financeiro para ${name}`}>
      {allowed ? "Retirar acesso" : "Permitir ver"}
    </Button>
  );
}
