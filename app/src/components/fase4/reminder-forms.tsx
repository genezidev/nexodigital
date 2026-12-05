"use client";

import { Ban, Plus, Send } from "lucide-react";
import { useState } from "react";
import { ConfirmAction } from "@/components/app/confirm-action";
import { Field } from "@/components/app/field";
import { FormDialog } from "@/components/app/form-dialog";
import { useDialogAction } from "@/components/fase4/improvement-forms";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api/client";
import {
  AUDIENCE_LABEL,
  REMINDER_AUDIENCES,
  REMINDER_REPEATS,
  REMINDER_TARGETS,
  REPEAT_LABEL,
  TARGET_LABEL,
  type ReminderAudience,
  type ReminderRepeat,
  type ReminderTarget,
} from "@/server/domain/reminder-schedule";

// Formularios de lembretes (agencia). Quem decide e o servidor (data no futuro, financeiro so ao responsavel, RLS).

export function NewReminderDialog({ clientId, timezone }: { clientId: string; timezone: string }) {
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [target, setTarget] = useState<ReminderTarget>("INICIO");
  const [audience, setAudience] = useState<ReminderAudience>("CLIENT_ALL");
  const [repeat, setRepeat] = useState<ReminderRepeat>("NENHUMA");
  const d = useDialogAction("Lembrete agendado.", () => {
    setTitle("");
    setMessage("");
    setDate("");
    setTime("");
    setTarget("INICIO");
    setAudience("CLIENT_ALL");
    setRepeat("NENHUMA");
  });
  const finance = target === "FINANCEIRO";
  return (
    <FormDialog
      open={d.open}
      onOpenChange={d.setOpen}
      trigger={
        <Button>
          <Plus aria-hidden="true" /> Novo lembrete
        </Button>
      }
      title="Novo lembrete"
      description={`Na hora marcada o aviso aparece no sino, vai por e-mail e chega no aparelho de quem ativou as notificações. A hora vale no fuso do cliente (${timezone}).`}
      submitLabel="Agendar"
      submitting={d.busy}
      formError={d.error}
      wide
      onSubmit={(e) => void d.run(e, () => api.createReminder(clientId, { title, message: message.trim() || null, date, time, target, audience: finance ? "CLIENT_OWNERS" : audience, repeat }))}
    >
      <Field id="rm-title" label="Título" hint="É o que aparece na notificação. Ex.: Enviar o vídeo da semana.">
        <Input id="rm-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} autoComplete="off" />
      </Field>
      <Field id="rm-message" label="Mensagem (opcional)" hint="Até 200 caracteres. Aparece na tela bloqueada do aparelho: não escreva dado sigiloso.">
        <Textarea id="rm-message" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={200} rows={2} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="rm-date" label="Data">
          <Input id="rm-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field id="rm-time" label="Hora">
          <Input id="rm-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </Field>
        <Field id="rm-repeat" label="Repetição">
          <NativeSelect id="rm-repeat" value={repeat} onChange={(e) => setRepeat(e.target.value as ReminderRepeat)}>
            {REMINDER_REPEATS.map((r) => (
              <option key={r} value={r}>
                {REPEAT_LABEL[r]}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="rm-target" label="Ao tocar, abrir">
          <NativeSelect id="rm-target" value={target} onChange={(e) => setTarget(e.target.value as ReminderTarget)}>
            {REMINDER_TARGETS.map((t) => (
              <option key={t} value={t}>
                {TARGET_LABEL[t]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="rm-audience" label="Quem recebe" hint={finance ? "O Financeiro é só do responsável." : undefined}>
          <NativeSelect id="rm-audience" value={finance ? "CLIENT_OWNERS" : audience} disabled={finance} onChange={(e) => setAudience(e.target.value as ReminderAudience)}>
            {REMINDER_AUDIENCES.map((a) => (
              <option key={a} value={a}>
                {AUDIENCE_LABEL[a]}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
    </FormDialog>
  );
}

export function SendReminderNowButton({ clientId, id, title, repeats }: { clientId: string; id: string; title: string; repeats: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Send aria-hidden="true" /> Enviar agora<span className="sr-only"> {title}</span>
      </Button>
      <ConfirmAction
        open={open}
        onOpenChange={setOpen}
        title="Enviar este lembrete agora?"
        description={
          repeats
            ? "O aviso sai já para o sino e o aparelho (o e-mail em até 5 minutos). As próximas repetições continuam agendadas."
            : "O aviso sai já para o sino e o aparelho (o e-mail em até 5 minutos) e este lembrete fica como enviado."
        }
        confirmLabel="Enviar agora"
        successMessage="Lembrete enviado."
        action={() => api.sendReminderNow(clientId, id)}
      />
    </>
  );
}

export function CancelReminderButton({ clientId, id, title }: { clientId: string; id: string; title: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Ban aria-hidden="true" /> Cancelar lembrete<span className="sr-only"> {title}</span>
      </Button>
      <ConfirmAction
        open={open}
        onOpenChange={setOpen}
        title="Cancelar este lembrete?"
        description="Ele não será mais enviado. Os avisos já entregues continuam no sino do cliente. Para mudar data ou texto, cancele e crie outro."
        confirmLabel="Cancelar lembrete"
        successMessage="Lembrete cancelado."
        action={() => api.cancelReminder(clientId, id)}
      />
    </>
  );
}
