"use client";

import { History, Trash2 } from "lucide-react";
import { useState } from "react";
import { ConfirmAction } from "@/components/app/confirm-action";
import { Field } from "@/components/app/field";
import { FormDialog } from "@/components/app/form-dialog";
import type { CycleOption } from "@/components/fase2/content-forms";
import { useDialogAction } from "@/components/fase4/improvement-forms";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { api } from "@/lib/api/client";
import { CHANNEL_LABEL, FORMAT_LABEL } from "@/lib/labels";

// Posts feitos antes do portal (spec 0007). Quem decide e o servidor (link, data, ciclo aberto, repetido).

export function RegisterPostDialog({ clientId, cycles, today }: { clientId: string; cycles: CycleOption[]; today: string }) {
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [publishedOn, setPublishedOn] = useState("");
  const [format, setFormat] = useState("ARTE");
  const [channel, setChannel] = useState("INSTAGRAM");
  const [cycleId, setCycleId] = useState("");
  const d = useDialogAction("Publicação registrada.", () => {
    setTitle("");
    setUrl("");
    setPublishedOn("");
  });
  const cycle = cycleId || cycles[0]?.id || "";
  return (
    <FormDialog
      open={d.open}
      onOpenChange={d.setOpen}
      trigger={
        <Button variant="outline" disabled={cycles.length === 0} title={cycles.length === 0 ? "Abra um ciclo antes de registrar" : undefined}>
          <History aria-hidden="true" /> Registrar post já publicado
        </Button>
      }
      title="Registrar post já publicado"
      description="Para o que foi publicado fora do fluxo do portal. A peça aparece para o cliente como publicada, marcada como registro sem aprovação, e não conta na cota."
      submitLabel="Registrar"
      submitting={d.busy}
      formError={d.error}
      wide
      onSubmit={(e) => void d.run(e, () => api.registerPublishedPost(clientId, { cycleId: cycle, title, publicationUrl: url, publishedOn, format, channel }))}
    >
      <Field id="rp-title" label="Título">
        <Input id="rp-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} autoComplete="off" />
      </Field>
      <Field id="rp-url" label="Link da publicação" hint="Ex.: https://www.instagram.com/p/...">
        <Input id="rp-url" type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} maxLength={2048} autoComplete="off" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="rp-date" label="Data da publicação">
          <Input id="rp-date" type="date" max={today} value={publishedOn} onChange={(e) => setPublishedOn(e.target.value)} />
        </Field>
        <Field id="rp-cycle" label="Guardar no ciclo" hint="Só ciclos abertos.">
          <NativeSelect id="rp-cycle" value={cycle} onChange={(e) => setCycleId(e.target.value)}>
            {cycles.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="rp-format" label="Formato">
          <NativeSelect id="rp-format" value={format} onChange={(e) => setFormat(e.target.value)}>
            {Object.entries(FORMAT_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="rp-channel" label="Canal">
          <NativeSelect id="rp-channel" value={channel} onChange={(e) => setChannel(e.target.value)}>
            {Object.entries(CHANNEL_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
    </FormDialog>
  );
}

export function RemoveRegisteredPostButton({ clientId, contentId }: { clientId: string; contentId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Trash2 aria-hidden="true" /> Remover registro
      </Button>
      <ConfirmAction
        open={open}
        onOpenChange={setOpen}
        title="Remover este registro?"
        description="O post some para o cliente e fica na sua lista como cancelado, com o histórico. Não dá para desfazer; para corrigir, registre de novo com os dados certos."
        confirmLabel="Remover registro"
        successMessage="Registro removido."
        action={() => api.removeRegisteredPost(clientId, contentId)}
      />
    </>
  );
}
