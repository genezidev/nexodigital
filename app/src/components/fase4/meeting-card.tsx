import type { ReactNode } from "react";
import { TaskToggleButton } from "@/components/fase4/meeting-forms";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDay } from "@/lib/labels";
import { formatMeetingWhen, MEETING_STATUS_LABEL, SIDE_LABEL } from "@/server/domain/meeting-state";
import type { MeetingDto } from "@/server/services/meetings";

// Cartao de reuniao (agencia e cliente). A data e a hora aparecem sempre no fuso da reuniao. O cliente so recebe, do banco, as
// tarefas do lado dele; a agencia ve todas e pode concluir/reabrir.

export function MeetingCard({ m, agency, clientId, canWrite = false, actions, today }: { m: MeetingDto; agency: boolean; clientId?: string; canWrite?: boolean; actions?: ReactNode; today: string }) {
  return (
    <Card data-testid="meeting-card">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          {m.title}
          <Badge variant={m.status === "REALIZADA" ? "success" : m.status === "CANCELADA" ? "outline" : "warning"}>{MEETING_STATUS_LABEL[m.status]}</Badge>
          {agency ? <Badge variant={m.visibility === "COMPARTILHADO" ? "success" : "outline"}>{m.visibility === "COMPARTILHADO" ? "Compartilhada" : "Interna"}</Badge> : null}
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {formatMeetingWhen(new Date(m.startsAt), m.timezone)}
          {m.durationMinutes ? ` · ${m.durationMinutes} min` : ""}
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {m.link ? (
          <p className="text-sm">
            <a href={m.link} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-4">
              Entrar na reunião (abre em nova aba)
            </a>
          </p>
        ) : null}
        {m.participants.length > 0 ? (
          <div>
            <h3 className="text-sm font-semibold">Participantes</h3>
            <p className="text-sm">{m.participants.join(", ")}</p>
          </div>
        ) : null}
        {m.agenda ? (
          <div>
            <h3 className="text-sm font-semibold">Pauta</h3>
            <p className="text-sm whitespace-pre-wrap">{m.agenda}</p>
          </div>
        ) : null}
        {m.materialLinks.length > 0 ? (
          <div>
            <h3 className="text-sm font-semibold">Materiais</h3>
            <ul className="flex flex-col gap-1 text-sm">
              {m.materialLinks.map((url, i) => (
                <li key={url}>
                  <a href={url} target="_blank" rel="noopener noreferrer" className="break-all text-primary underline underline-offset-4">
                    Material {i + 1}: {new URL(url).hostname} (abre em nova aba)
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {m.minutes ? (
          <div>
            <h3 className="text-sm font-semibold">Ata</h3>
            <p className="text-sm whitespace-pre-wrap">{m.minutes}</p>
          </div>
        ) : null}
        {m.decisions.length > 0 ? (
          <div>
            <h3 className="text-sm font-semibold">Decisões</h3>
            <ul className="list-disc pl-5 text-sm">
              {m.decisions.map((d) => <li key={d.id}>{d.text}</li>)}
            </ul>
          </div>
        ) : null}
        {m.tasks.length > 0 ? (
          <div>
            <h3 className="text-sm font-semibold">{agency ? "Tarefas" : "Suas tarefas"}</h3>
            <ul className="flex flex-col gap-1 text-sm">
              {m.tasks.map((t) => {
                const late = t.status === "ABERTA" && t.dueOn !== null && t.dueOn < today;
                return (
                  <li key={t.id} className="flex flex-wrap items-center gap-2" data-testid="meeting-task">
                    <span className={t.status === "CONCLUIDA" ? "line-through text-muted-foreground" : undefined}>{t.title}</span>
                    <Badge variant="outline">{t.ownerName ? `${SIDE_LABEL[t.ownerSide]}: ${t.ownerName}` : SIDE_LABEL[t.ownerSide]}</Badge>
                    {t.dueOn ? <span className="text-muted-foreground">Prazo {formatDay(t.dueOn)}</span> : <span className="text-muted-foreground">Sem prazo</span>}
                    {t.status === "CONCLUIDA" ? <Badge variant="success">Concluída</Badge> : late ? <Badge variant="destructive">Atrasada</Badge> : null}
                    {agency && canWrite && clientId && m.status !== "CANCELADA" ? <TaskToggleButton clientId={clientId} meetingId={m.id} taskId={t.id} title={t.title} status={t.status} /> : null}
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </CardContent>
    </Card>
  );
}
