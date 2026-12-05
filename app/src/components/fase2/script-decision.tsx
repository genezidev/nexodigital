"use client";

import { Check } from "lucide-react";
import { useState } from "react";
import { ConfirmAction } from "@/components/app/confirm-action";
import { ReasonDialog } from "@/components/app/reason-dialog";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api/client";

/** Spec 0011: a pessoa do cliente com direito de aprovar decide o roteiro (ou o video sem conteudo ligado). */
export function ScriptDecision({ scriptId, video }: { scriptId: string; video: boolean }) {
  const [open, setOpen] = useState(false);
  const what = video ? "vídeo" : "roteiro";
  return (
    <div className="flex flex-wrap gap-3">
      <Button onClick={() => setOpen(true)}>
        <Check aria-hidden="true" /> {video ? "Aprovar vídeo" : "Aprovar roteiro"}
      </Button>
      <ConfirmAction
        open={open}
        onOpenChange={setOpen}
        title={`Aprovar o ${what}?`}
        description={video ? "O roteiro fica finalizado. A aprovação é registrada com o seu nome e o horário." : "O roteiro fica liberado para você gravar. A aprovação é registrada com o seu nome e o horário."}
        confirmLabel="Aprovar"
        successMessage={video ? "Vídeo aprovado." : "Roteiro aprovado."}
        destructive={false}
        action={() => api.decideScript(scriptId, { decision: "APROVADO" })}
      />
      <ReasonDialog
        trigger={<Button variant="outline">Pedir ajuste</Button>}
        title="Pedir ajuste"
        description={`Escreva o que precisa mudar no ${what}. A agência recebe o seu texto.`}
        submitLabel="Enviar pedido"
        successMessage="Pedido de ajuste enviado."
        run={(comment) => api.decideScript(scriptId, { decision: "AJUSTE", comment })}
      />
    </div>
  );
}
