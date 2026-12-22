"use client";

import { Check, Pencil, Plus, Trash2, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { FormDialog } from "@/components/app/form-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { api, ApiError } from "@/lib/api/client";
import { IDEA_FORMAT_LABEL, IDEA_FORMATS } from "@/lib/ideas";

export interface Option {
  value: string;
  label: string;
}

/** Abre, envia e fecha uma janela de formulario, com o erro do servidor no topo. */
function useSubmit(done: string) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return {
    open,
    busy,
    error,
    change: (next: boolean) => {
      if (busy) return;
      setOpen(next);
      setError(null);
    },
    run: (e: FormEvent, action: () => Promise<unknown>) => {
      e.preventDefault();
      setBusy(true);
      setError(null);
      action()
        .then(() => {
          toast.success(done);
          setOpen(false);
          router.refresh();
        })
        .catch((err) => setError(err instanceof ApiError ? err.message : "Não foi possível concluir. Tente novamente."))
        .finally(() => setBusy(false));
    },
  };
}

export interface IdeaDefaults {
  id: string;
  url: string;
  title: string;
  format: string;
  cycleId: string | null;
  note: string | null;
}

export function IdeaFormDialog({ clientId, idea, cycles, defaultCycle }: { clientId?: string; idea?: IdeaDefaults; cycles: Option[]; defaultCycle?: string }) {
  const f = useSubmit(idea ? "Ideia atualizada." : "Ideia salva.");
  const submit = (e: FormEvent<HTMLFormElement>) => {
    const d = new FormData(e.currentTarget);
    const text = (name: string) => String(d.get(name) ?? "").trim();
    const body = { url: text("url"), title: text("title"), format: text("format"), cycleId: text("cycleId") || null, note: text("note") || null };
    f.run(e, () => (idea ? api.editIdea(clientId, idea.id, body) : api.createIdea(clientId, body)));
  };
  return (
    <FormDialog
      open={f.open}
      onOpenChange={f.change}
      trigger={
        idea ? (
          <Button size="sm" variant="ghost">
            <Pencil aria-hidden="true" /> Editar<span className="sr-only">: {idea.title}</span>
          </Button>
        ) : (
          <Button>
            <Plus aria-hidden="true" /> Nova ideia
          </Button>
        )
      }
      title={idea ? "Editar ideia" : "Nova ideia"}
      description="Guarde o link de um post ou Reel que vale como inspiração."
      submitLabel="Salvar"
      submitting={f.busy}
      formError={f.error}
      onSubmit={submit}
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor="idea-url">Link do Instagram</Label>
        <Input id="idea-url" name="url" type="url" inputMode="url" required maxLength={500} defaultValue={idea?.url} placeholder="https://www.instagram.com/p/…" />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="idea-title">Título</Label>
        <Input id="idea-title" name="title" required maxLength={160} defaultValue={idea?.title} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="idea-format">Formato</Label>
        <NativeSelect id="idea-format" name="format" defaultValue={idea?.format ?? "POST"}>
          {IDEA_FORMATS.map((v) => (
            <option key={v} value={v}>
              {IDEA_FORMAT_LABEL[v]}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="idea-cycle">Ciclo (opcional)</Label>
        <NativeSelect id="idea-cycle" name="cycleId" defaultValue={idea ? (idea.cycleId ?? "") : (defaultCycle ?? "")}>
          <option value="">Sem ciclo</option>
          {cycles.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="idea-note">O que aproveitar (opcional)</Label>
        <Textarea id="idea-note" name="note" rows={3} maxLength={1000} defaultValue={idea?.note ?? ""} />
      </div>
    </FormDialog>
  );
}

export function DeleteIdeaDialog({ clientId, id, title }: { clientId?: string; id: string; title: string }) {
  const f = useSubmit("Ideia excluída.");
  return (
    <FormDialog
      open={f.open}
      onOpenChange={f.change}
      trigger={
        <Button size="sm" variant="ghost">
          <Trash2 aria-hidden="true" /> Excluir<span className="sr-only">: {title}</span>
        </Button>
      }
      title="Excluir esta ideia?"
      description="Ela sai do banco de ideias. Não há como desfazer."
      submitLabel="Excluir"
      busyLabel="Excluindo…"
      submitting={f.busy}
      formError={f.error}
      onSubmit={(e) => f.run(e, () => api.deleteIdea(clientId, id))}
      destructive
    >
      <p className="text-sm font-medium break-words">{title}</p>
    </FormDialog>
  );
}

export function UseIdeaDialog({ clientId, id, title, used, contents }: { clientId: string; id: string; title: string; used: boolean; contents: Option[] }) {
  const f = useSubmit(used ? "A ideia voltou a ficar disponível." : "Ideia marcada como usada.");
  const submit = (e: FormEvent<HTMLFormElement>) => {
    const contentId = used ? null : String(new FormData(e.currentTarget).get("contentId") ?? "") || null;
    f.run(e, () => api.setIdeaUsed(clientId, id, { used: !used, contentId }));
  };
  return (
    <FormDialog
      open={f.open}
      onOpenChange={f.change}
      trigger={
        <Button size="sm" variant="outline">
          {used ? <Undo2 aria-hidden="true" /> : <Check aria-hidden="true" />}
          {used ? "Desfazer uso" : "Marcar como usada"}
          <span className="sr-only">: {title}</span>
        </Button>
      }
      title={used ? "Voltar para disponível?" : "Marcar como usada"}
      description={used ? "A ideia volta a aparecer como disponível." : "O cliente vê que a ideia foi usada."}
      submitLabel={used ? "Voltar" : "Marcar"}
      submitting={f.busy}
      formError={f.error}
      onSubmit={submit}
    >
      {used ? null : (
        <div className="flex flex-col gap-2">
          <Label htmlFor="idea-content">Peça criada a partir dela (opcional)</Label>
          <NativeSelect id="idea-content" name="contentId" defaultValue="">
            <option value="">Nenhuma</option>
            {contents.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
    </FormDialog>
  );
}
