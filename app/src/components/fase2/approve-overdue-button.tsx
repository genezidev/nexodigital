"use client";

import { Check } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { FormDialog } from "@/components/app/form-dialog";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api/client";

/** Aprovacao por falta de resposta (spec 0012): pede confirmacao e diz como fica registrado. */
export function ApproveOverdueButton({ clientId, contentId, title }: { clientId: string; contentId: string; title: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setError(null);
      }}
      trigger={
        <Button size="sm" variant="outline">
          <Check aria-hidden="true" /> Aprovar por prazo<span className="sr-only">: {title}</span>
        </Button>
      }
      title="Aprovar por falta de resposta?"
      description="O cliente não respondeu em 3 dias úteis. A peça passa a Aprovada e fica registrado, para você e para o cliente, que foi aprovada pela agência por causa do prazo. Depois é só publicar."
      submitLabel="Aprovar"
      busyLabel="Aprovando…"
      submitting={busy}
      formError={error}
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        api
          .approveByDeadline(clientId, contentId)
          .then(() => {
            toast.success("Peça aprovada por prazo.");
            setOpen(false);
            router.refresh();
          })
          .catch((err) => setError(err instanceof ApiError ? err.message : "Não foi possível aprovar agora."))
          .finally(() => setBusy(false));
      }}
    >
      <p className="text-sm font-medium">{title}</p>
    </FormDialog>
  );
}
