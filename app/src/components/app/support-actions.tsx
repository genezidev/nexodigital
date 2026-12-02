"use client";

import { Check, Copy, Eye, Loader2, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Field, FormError } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, api } from "@/lib/api/client";
import { formatDateTime } from "@/lib/formatting/date";

type Created = Awaited<ReturnType<typeof api.createTempPassword>>;

const message = (c: Created) =>
  `Acesso ao portal\nEndereço: ${c.loginUrl}\nE-mail: ${c.email}\nSenha temporária: ${c.password}\nVale até ${formatDateTime(c.expiresAt)}. No primeiro acesso você cria a sua senha.`;

/** Cria a senha temporaria e a mostra UMA vez. Ela nao fica guardada no navegador nem no servidor (la so o hash). */
export function TempPasswordDialog({ clientId, memberId, name, open, onOpenChange }: { clientId: string; memberId: string; name: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const [created, setCreated] = useState<Created | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      setCreated(await api.createTempPassword(clientId, memberId));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Não foi possível criar a senha. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(message(created!));
      setCopied(true);
      toast.success("Mensagem copiada.");
    } catch {
      toast.error("Não foi possível copiar sozinho. Selecione o texto e use Ctrl+C.");
    }
  }

  function close(next: boolean) {
    if (busy) return;
    onOpenChange(next);
    if (!next) {
      if (created) router.refresh();
      setCreated(null);
      setCopied(false);
      setError(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        {created ? (
          <>
            <DialogHeader>
              <DialogTitle>Senha temporária criada</DialogTitle>
              <DialogDescription>
                Envie a mensagem abaixo a {created.name} por um canal seguro. <strong>A senha aparece só agora</strong>: depois de fechar não há como vê-la.
              </DialogDescription>
            </DialogHeader>
            <Field id="temp-message" label="Mensagem com o acesso">
              <Textarea id="temp-message" readOnly rows={6} className="font-mono text-sm" value={message(created)} onFocus={(e) => e.currentTarget.select()} />
            </Field>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => void copy()}>
                {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                {copied ? "Copiado" : "Copiar mensagem"}
              </Button>
              <Button type="button" onClick={() => close(false)}>
                Concluir
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Criar senha temporária para {name}?</DialogTitle>
              <DialogDescription>
                A senha atual deixa de funcionar e os aparelhos conectados saem. A nova vale por 72 horas e, no primeiro acesso, a pessoa é obrigada a criar a dela. Vale para a
                conta inteira, mesmo que ela acesse mais de uma empresa.
              </DialogDescription>
            </DialogHeader>
            <FormError message={error} />
            <DialogFooter>
              <Button type="button" variant="outline" disabled={busy} onClick={() => close(false)}>
                Cancelar
              </Button>
              <Button type="button" disabled={busy} onClick={() => void create()}>
                {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <TriangleAlert aria-hidden="true" />}
                Criar senha temporária
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Faixa fixa do modo suporte, no topo de todas as telas do portal. */
export function SupportBanner({ personName, expiresAt }: { personName: string; expiresAt: string }) {
  const [busy, setBusy] = useState(false);
  async function stop() {
    setBusy(true);
    try {
      const { returnTo } = await api.stopSupport();
      // Carga completa: nada do portal da pessoa fica em memoria ao voltar.
      window.location.assign(returnTo);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Não foi possível encerrar o suporte. Tente novamente.");
      setBusy(false);
    }
  }
  return (
    <div role="region" aria-label="Modo suporte" className="flex flex-wrap items-center justify-between gap-2 bg-amber-300 px-4 py-2 text-sm text-black md:px-8">
      <p className="flex items-center gap-2">
        <Eye className="size-4 shrink-0" aria-hidden="true" />
        <span>
          <strong>Modo suporte:</strong> você está vendo o portal como {personName}. Somente leitura, até {formatDateTime(expiresAt)}.
        </span>
      </p>
      <Button type="button" size="sm" variant="outline" className="border-black bg-white text-black hover:bg-black hover:text-white dark:bg-white dark:hover:bg-black" disabled={busy} onClick={() => void stop()}>
        {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
        Encerrar suporte
      </Button>
    </div>
  );
}
