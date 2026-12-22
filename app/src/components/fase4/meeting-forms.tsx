"use client";

import { CalendarPlus, ListChecks, MessageSquareText, Pencil, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/app/field";
import { FormDialog } from "@/components/app/form-dialog";
import { describe, useDialogAction } from "@/components/fase4/improvement-forms";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api/client";
import { DEFAULT_TIMEZONE, TIMEZONES } from "@/lib/timezones";
import { nextMeetingStatuses, MEETING_STATUS_LABEL, type MeetingStatus, type MeetingVisibility, type TaskSide, type TaskStatus } from "@/server/domain/meeting-state";

// Formularios de reunioes (agencia). Quem decide e o servidor (strictObject, maquina de status, gatilhos do banco); o erro volta
// escrito no proprio formulario. A hora e sempre no fuso escolhido, que comeca no fuso do cliente.

const nz = (v: string) => (v.trim() === "" ? null : v.trim());
const lines = (v: string) => v.split(/\s+/).filter(Boolean);
const names = (v: string) => v.split(/\r?\n|,/).map((n) => n.trim()).filter(Boolean);

function TimezoneSelect({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const known = TIMEZONES.some((t) => t.value === value);
  return (
    <NativeSelect id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      {known ? null : <option value={value}>{value}</option>}
      {TIMEZONES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
    </NativeSelect>
  );
}

export function NewMeetingDialog({ clientId, timezone }: { clientId: string; timezone: string }) {
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [tz, setTz] = useState(timezone || DEFAULT_TIMEZONE);
  const [duration, setDuration] = useState("");
  const [link, setLink] = useState("");
  const [agenda, setAgenda] = useState("");
  const [participants, setParticipants] = useState("");
  const [materials, setMaterials] = useState("");
  const d = useDialogAction("Reunião agendada como interna.", () => { setTitle(""); setDate(""); setTime(""); setDuration(""); setLink(""); setAgenda(""); setParticipants(""); setMaterials(""); });
  return (
    <FormDialog
      open={d.open}
      onOpenChange={d.setOpen}
      trigger={<Button><Plus aria-hidden="true" /> Nova reunião</Button>}
      title="Nova reunião"
      description="Nasce interna: o cliente só vê depois que o administrador compartilhar. A hora vale no fuso escolhido."
      submitLabel="Agendar"
      submitting={d.busy}
      formError={d.error}
      wide
      onSubmit={(e) => void d.run(e, () => api.createMeeting(clientId, { title, date, time, timezone: tz, durationMinutes: duration.trim() === "" ? null : Number(duration), link: nz(link), agenda: nz(agenda), participants: names(participants), materialLinks: lines(materials) }))}
    >
      <Field id="mt-title" label="Título"><Input id="mt-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} autoComplete="off" /></Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="mt-date" label="Data"><Input id="mt-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field id="mt-time" label="Hora"><Input id="mt-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} /></Field>
        <Field id="mt-tz" label="Fuso horário"><TimezoneSelect id="mt-tz" value={tz} onChange={setTz} /></Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="mt-dur" label="Duração em minutos (opcional)"><Input id="mt-dur" inputMode="numeric" value={duration} onChange={(e) => setDuration(e.target.value)} /></Field>
        <Field id="mt-link" label="Link da chamada (opcional)" hint="Endereço https."><Input id="mt-link" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} autoComplete="off" /></Field>
      </div>
      <Field id="mt-part" label="Participantes (um por linha)"><Textarea id="mt-part" value={participants} onChange={(e) => setParticipants(e.target.value)} rows={3} /></Field>
      <Field id="mt-agenda" label="Pauta (opcional)"><Textarea id="mt-agenda" value={agenda} onChange={(e) => setAgenda(e.target.value)} maxLength={3000} rows={3} /></Field>
      <Field id="mt-mat" label="Links de materiais (opcional)" hint="Um endereço https por linha (documento, PDF), até 10."><Textarea id="mt-mat" value={materials} onChange={(e) => setMaterials(e.target.value)} rows={3} /></Field>
    </FormDialog>
  );
}

export interface EditableMeeting {
  id: string;
  title: string;
  localDate: string;
  localTime: string;
  timezone: string;
  durationMinutes: number | null;
  link: string | null;
  agenda: string | null;
  minutes: string | null;
  participants: string[];
  materialLinks: string[];
  status: MeetingStatus;
}

export function EditMeetingDialog({ clientId, m }: { clientId: string; m: EditableMeeting }) {
  const [title, setTitle] = useState(m.title);
  const [date, setDate] = useState(m.localDate);
  const [time, setTime] = useState(m.localTime);
  const [tz, setTz] = useState(m.timezone);
  const [duration, setDuration] = useState(m.durationMinutes ? String(m.durationMinutes) : "");
  const [link, setLink] = useState(m.link ?? "");
  const [agenda, setAgenda] = useState(m.agenda ?? "");
  const [participants, setParticipants] = useState(m.participants.join("\n"));
  const [materials, setMaterials] = useState(m.materialLinks.join("\n"));
  const d = useDialogAction("Reunião atualizada.");
  return (
    <FormDialog
      open={d.open}
      onOpenChange={d.setOpen}
      trigger={<Button variant="outline" size="sm"><Pencil aria-hidden="true" /> Editar<span className="sr-only"> {m.title}</span></Button>}
      title="Editar reunião"
      description="Realizada e compartilhada não se edita: deixe de compartilhar para corrigir."
      submitLabel="Salvar"
      submitting={d.busy}
      formError={d.error}
      wide
      onSubmit={(e) => void d.run(e, () => api.editMeeting(clientId, m.id, { title, date, time, timezone: tz, durationMinutes: duration.trim() === "" ? null : Number(duration), link: nz(link), agenda: nz(agenda), participants: names(participants), materialLinks: lines(materials), minutes: m.minutes }))}
    >
      <Field id={`me-title-${m.id}`} label="Título"><Input id={`me-title-${m.id}`} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} autoComplete="off" /></Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id={`me-date-${m.id}`} label="Data"><Input id={`me-date-${m.id}`} type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field id={`me-time-${m.id}`} label="Hora"><Input id={`me-time-${m.id}`} type="time" value={time} onChange={(e) => setTime(e.target.value)} /></Field>
        <Field id={`me-tz-${m.id}`} label="Fuso horário"><TimezoneSelect id={`me-tz-${m.id}`} value={tz} onChange={setTz} /></Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`me-dur-${m.id}`} label="Duração em minutos (opcional)"><Input id={`me-dur-${m.id}`} inputMode="numeric" value={duration} onChange={(e) => setDuration(e.target.value)} /></Field>
        <Field id={`me-link-${m.id}`} label="Link da chamada (opcional)"><Input id={`me-link-${m.id}`} inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} autoComplete="off" /></Field>
      </div>
      <Field id={`me-part-${m.id}`} label="Participantes (um por linha)"><Textarea id={`me-part-${m.id}`} value={participants} onChange={(e) => setParticipants(e.target.value)} rows={3} /></Field>
      <Field id={`me-agenda-${m.id}`} label="Pauta (opcional)"><Textarea id={`me-agenda-${m.id}`} value={agenda} onChange={(e) => setAgenda(e.target.value)} maxLength={3000} rows={3} /></Field>
      <Field id={`me-mat-${m.id}`} label="Links de materiais (opcional)" hint="Um endereço https por linha, até 10."><Textarea id={`me-mat-${m.id}`} value={materials} onChange={(e) => setMaterials(e.target.value)} rows={3} /></Field>
    </FormDialog>
  );
}

export function ChangeMeetingStatusDialog({ clientId, id, title, status }: { clientId: string; id: string; title: string; status: MeetingStatus }) {
  const options = nextMeetingStatuses(status);
  const [to, setTo] = useState<MeetingStatus>(options[0] ?? status);
  const [minutes, setMinutes] = useState("");
  const d = useDialogAction("Situação atualizada.", () => setMinutes(""));
  if (options.length === 0) return null;
  return (
    <FormDialog
      open={d.open}
      onOpenChange={d.setOpen}
      trigger={<Button variant="outline" size="sm">Mudar situação<span className="sr-only"> de {title}</span></Button>}
      title="Mudar situação da reunião"
      description="Cada mudança fica registrada. Depois de realizada, a reunião é final."
      submitLabel="Salvar situação"
      submitting={d.busy}
      formError={d.error}
      onSubmit={(e) => void d.run(e, () => api.setMeetingStatus(clientId, id, { to, minutes: to === "REALIZADA" ? nz(minutes) : null }))}
    >
      <Field id={`ms-to-${id}`} label="Nova situação">
        <NativeSelect id={`ms-to-${id}`} value={to} onChange={(e) => setTo(e.target.value as MeetingStatus)}>
          {options.map((o) => <option key={o} value={o}>{MEETING_STATUS_LABEL[o]}</option>)}
        </NativeSelect>
      </Field>
      {to === "REALIZADA" ? (
        <Field id={`ms-min-${id}`} label="Ata (opcional)" hint="Pode ser escrita agora ou depois."><Textarea id={`ms-min-${id}`} value={minutes} onChange={(e) => setMinutes(e.target.value)} maxLength={6000} rows={5} /></Field>
      ) : null}
    </FormDialog>
  );
}

export function MinutesDialog({ clientId, id, title, minutes }: { clientId: string; id: string; title: string; minutes: string | null }) {
  const [text, setText] = useState(minutes ?? "");
  const d = useDialogAction("Ata salva.");
  return (
    <FormDialog
      open={d.open}
      onOpenChange={d.setOpen}
      trigger={<Button variant="outline" size="sm"><MessageSquareText aria-hidden="true" /> Ata<span className="sr-only"> de {title}</span></Button>}
      title="Ata da reunião"
      description="O que foi conversado. Depois de compartilhada, a ata não se edita."
      submitLabel="Salvar ata"
      submitting={d.busy}
      formError={d.error}
      wide
      onSubmit={(e) => void d.run(e, () => api.saveMeetingMinutes(clientId, id, nz(text)))}
    >
      <Field id={`mn-${id}`} label="Ata"><Textarea id={`mn-${id}`} value={text} onChange={(e) => setText(e.target.value)} maxLength={6000} rows={8} /></Field>
    </FormDialog>
  );
}

export function AddDecisionDialog({ clientId, id, title }: { clientId: string; id: string; title: string }) {
  const [text, setText] = useState("");
  const d = useDialogAction("Decisão registrada.", () => setText(""));
  return (
    <FormDialog
      open={d.open}
      onOpenChange={d.setOpen}
      trigger={<Button variant="outline" size="sm"><ListChecks aria-hidden="true" /> Decisão<span className="sr-only"> de {title}</span></Button>}
      title="Registrar decisão"
      description="Uma decisão tomada na reunião. Só se acrescenta, nunca se apaga."
      submitLabel="Registrar"
      submitting={d.busy}
      formError={d.error}
      onSubmit={(e) => void d.run(e, () => api.addMeetingDecision(clientId, id, text))}
    >
      <Field id={`dc-${id}`} label="Decisão"><Textarea id={`dc-${id}`} value={text} onChange={(e) => setText(e.target.value)} maxLength={600} rows={3} /></Field>
    </FormDialog>
  );
}

export function AddTaskDialog({ clientId, id, title }: { clientId: string; id: string; title: string }) {
  const [task, setTask] = useState("");
  const [side, setSide] = useState<TaskSide>("AGENCIA");
  const [owner, setOwner] = useState("");
  const [due, setDue] = useState("");
  const d = useDialogAction("Tarefa criada.", () => { setTask(""); setSide("AGENCIA"); setOwner(""); setDue(""); });
  return (
    <FormDialog
      open={d.open}
      onOpenChange={d.setOpen}
      trigger={<Button variant="outline" size="sm"><CalendarPlus aria-hidden="true" /> Tarefa<span className="sr-only"> de {title}</span></Button>}
      title="Nova tarefa"
      description="Tarefas do lado do cliente aparecem para ele quando a reunião for compartilhada. As da agência ficam internas."
      submitLabel="Criar tarefa"
      submitting={d.busy}
      formError={d.error}
      onSubmit={(e) => void d.run(e, () => api.addMeetingTask(clientId, id, { title: task, ownerSide: side, ownerName: nz(owner), dueOn: due === "" ? null : due }))}
    >
      <Field id={`tk-title-${id}`} label="Tarefa"><Input id={`tk-title-${id}`} value={task} onChange={(e) => setTask(e.target.value)} maxLength={200} autoComplete="off" /></Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id={`tk-side-${id}`} label="Lado do responsável">
          <NativeSelect id={`tk-side-${id}`} value={side} onChange={(e) => setSide(e.target.value as TaskSide)}>
            <option value="AGENCIA">Agência</option>
            <option value="CLIENTE">Cliente</option>
          </NativeSelect>
        </Field>
        <Field id={`tk-own-${id}`} label="Responsável (nome)"><Input id={`tk-own-${id}`} value={owner} onChange={(e) => setOwner(e.target.value)} maxLength={120} autoComplete="off" /></Field>
        <Field id={`tk-due-${id}`} label="Prazo (opcional)"><Input id={`tk-due-${id}`} type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
      </div>
    </FormDialog>
  );
}

export function TaskToggleButton({ clientId, meetingId, taskId, title, status }: { clientId: string; meetingId: string; taskId: string; title: string; status: TaskStatus }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const done = status === "CONCLUIDA";
  async function toggle() {
    setBusy(true);
    try {
      await api.updateMeetingTask(clientId, meetingId, taskId, { status: done ? "ABERTA" : "CONCLUIDA" });
      toast.success(done ? "Tarefa reaberta." : "Tarefa concluída.");
      router.refresh();
    } catch (err) {
      toast.error(describe(err, "Não foi possível alterar agora."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Button type="button" variant="ghost" size="sm" onClick={() => void toggle()} disabled={busy}>
      {done ? "Reabrir" : "Concluir"}
      <span className="sr-only"> a tarefa {title}</span>
    </Button>
  );
}

export function MeetingShareButton({ clientId, id, title, visibility }: { clientId: string; id: string; title: string; visibility: MeetingVisibility }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const shared = visibility === "COMPARTILHADO";
  async function toggle() {
    setBusy(true);
    try {
      await api.setMeetingVisibility(clientId, id, shared ? "INTERNO" : "COMPARTILHADO");
      toast.success(shared ? "Deixou de ser compartilhada." : "Reunião compartilhada com o cliente.");
      router.refresh();
    } catch (err) {
      toast.error(describe(err, "Não foi possível alterar agora."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Button type="button" variant="secondary" size="sm" onClick={() => void toggle()} disabled={busy}>
      {shared ? "Deixar de compartilhar" : "Compartilhar com o cliente"}
      <span className="sr-only"> {title}</span>
    </Button>
  );
}
