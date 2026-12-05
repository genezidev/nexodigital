import { CalendarClock, Sparkles } from "lucide-react";
import Link from "next/link";
import { MetricCards } from "@/components/fase4/metric-cards";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCents } from "@/lib/formatting/money";
import { CATEGORY_LABEL, STATUS_LABEL } from "@/server/domain/improvement-state";
import { formatMeetingWhen } from "@/server/domain/meeting-state";
import { formatDay } from "@/lib/labels";
import { NETWORK_LABEL, type Network } from "@/server/services/metrics";
import type { AgencyDashboard, ClientDashboard } from "@/server/services/dashboard";

// Blocos dos paineis (spec 0005, P6). Cada bloco so existe quando ha o que mostrar; dado ausente e dito ("sem dado"), nunca zero.

export function ClientActionsCard({ a }: { a: ClientDashboard["actions"] }) {
  const lines: { key: string; text: string; href: string; cta: string; urgent?: boolean }[] = [];
  if (a.approvals > 0) lines.push({ key: "ap", text: `${a.approvals} peça(s) aguardando a sua aprovação`, href: "/portal/approvals", cta: "Ver aprovações" });
  if (a.recordings > 0) lines.push({ key: "rec", text: `${a.recordings} roteiro(s) aguardando a sua gravação`, href: "/portal/scripts", cta: "Ver roteiros" });
  if (a.openTasks > 0) lines.push({ key: "tk", text: a.overdueTasks > 0 ? `${a.openTasks} tarefa(s) combinada(s) em aberto, ${a.overdueTasks} atrasada(s)` : `${a.openTasks} tarefa(s) combinada(s) em aberto`, href: "/portal/meetings", cta: "Ver reuniões", urgent: a.overdueTasks > 0 });
  if (a.invoice) {
    const late = a.invoice.status === "VENCIDA";
    lines.push({ key: "inv", text: `${late ? "Cobrança vencida" : "Cobrança em aberto"}: ${formatCents(a.invoice.balanceCents)}, vencimento ${formatDay(a.invoice.dueOn)}`, href: `/portal/finance/${a.invoice.id}`, cta: "Ver cobrança", urgent: late });
  }
  return (
    <Card data-testid="client-actions">
      <CardHeader>
        <CardTitle>Ações necessárias</CardTitle>
        <CardDescription>O que depende de você agora.</CardDescription>
      </CardHeader>
      <CardContent>
        {lines.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nada pendente com você no momento.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {lines.map((l) => (
              <li key={l.key} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {l.text}
                  {l.urgent ? <Badge variant="destructive" className="ml-2">Atenção</Badge> : null}
                </span>
                <Button asChild variant="outline"><Link href={l.href}>{l.cta}</Link></Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

export function NextMeetingCard({ m }: { m: ClientDashboard["nextMeeting"] }) {
  return (
    <Card data-testid="next-meeting">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><CalendarClock className="size-5" aria-hidden="true" /> Próxima reunião</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {m ? (
          <>
            <p className="font-medium">{m.title}</p>
            <p className="text-sm text-muted-foreground">{formatMeetingWhen(new Date(m.startsAt), m.timezone)}</p>
            {m.link ? (
              <a href={m.link} target="_blank" rel="noopener noreferrer" className="text-sm text-primary underline underline-offset-4">Entrar na reunião (abre em nova aba)</a>
            ) : null}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Nenhuma reunião marcada com você por enquanto.</p>
        )}
        <Button asChild variant="link" className="w-fit px-0"><Link href="/portal/meetings">Ver todas as reuniões</Link></Button>
      </CardContent>
    </Card>
  );
}

export function MetricsPreview({ d }: { d: ClientDashboard }) {
  const name = (id: string) => {
    const a = d.metricAccounts.find((x) => x.id === id);
    return a ? `${NETWORK_LABEL[a.network as Network] ?? a.network} ${a.handle}` : "Canal";
  };
  return (
    <section aria-labelledby="dash-metrics" data-testid="metrics-preview">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="dash-metrics" className="text-lg font-semibold">Indicadores</h2>
        <span className="text-sm text-muted-foreground">{d.metricsUpdatedAt ? `Atualizado em ${formatDay(d.metricsUpdatedAt)}` : "Sem dado publicado"}</span>
      </div>
      {d.metrics && d.metrics.length > 0 ? (
        <MetricCards cards={d.metrics} accountLabel={name} />
      ) : (
        <p className="text-sm text-muted-foreground">Quando a agência publicar os números do período, eles aparecem aqui, com a comparação e a fonte.</p>
      )}
      <Button asChild variant="link" className="mt-2 px-0"><Link href="/portal/metrics">Ver todos os indicadores</Link></Button>
    </section>
  );
}

export function RecentImprovements({ items }: { items: NonNullable<ClientDashboard["improvements"]> }) {
  return (
    <Card data-testid="recent-improvements">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Sparkles className="size-5" aria-hidden="true" /> Melhorias recentes</CardTitle>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma melhoria compartilhada ainda.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {items.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{i.title}</span>
                <Badge variant="outline">{CATEGORY_LABEL[i.category]}</Badge>
                <Badge variant={i.status === "CONCLUIDA" ? "success" : "warning"}>{STATUS_LABEL[i.status]}</Badge>
                <span className="text-muted-foreground">{i.completedAt ? formatDay(i.completedAt.slice(0, 10)) : formatDay(i.occurredOn)}</span>
              </li>
            ))}
          </ul>
        )}
        <Button asChild variant="link" className="mt-2 px-0"><Link href="/portal/improvements">Ver todas as melhorias</Link></Button>
      </CardContent>
    </Card>
  );
}

const PENDING_LABELS: { key: keyof AgencyDashboard["clients"][number]; label: string }[] = [
  { key: "approvals", label: "Aprovações paradas" },
  { key: "recordingsWaiting", label: "Aguardando gravação" },
  { key: "recordingsToReview", label: "Gravações a tratar" },
  { key: "reportsToPublish", label: "Relatórios a publicar" },
  { key: "overdueInvoices", label: "Cobranças vencidas" },
  { key: "overdueTasks", label: "Tarefas atrasadas" },
  { key: "meetingsThisWeek", label: "Reuniões na semana" },
];

export function AgencyPendingCard({ d }: { d: AgencyDashboard }) {
  return (
    <Card data-testid="agency-pending">
      <CardHeader>
        <CardTitle>Pendências por cliente</CardTitle>
        <CardDescription>
          O que está parado ou chegando. Cobrança só aparece para quem pode ver o financeiro do cliente.
          {d.truncated ? " Mostrando os primeiros 50 clientes." : ""}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {d.clients.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma pendência nos seus clientes.</p>
        ) : (
          <ul className="divide-y">
            {d.clients.map((c) => (
              <li key={c.clientId} className="flex flex-col gap-2 py-3" data-testid="pending-client">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{c.clientName}</span>
                  <Button asChild variant="outline" size="sm"><Link href={`/admin/clients/${c.clientId}`}>Abrir<span className="sr-only"> {c.clientName}</span></Link></Button>
                </div>
                <ul className="flex flex-wrap gap-2 text-sm">
                  {PENDING_LABELS.map(({ key, label }) => {
                    const v = c[key];
                    if (typeof v !== "number" || v === 0) return null;
                    return <li key={key}><Badge variant={key === "overdueInvoices" || key === "overdueTasks" ? "destructive" : "outline"}>{label}: {v}</Badge></li>;
                  })}
                </ul>
              </li>
            ))}
          </ul>
        )}
        {d.clientsWithoutPending > 0 && d.clients.length > 0 ? <p className="mt-3 text-sm text-muted-foreground">{d.clientsWithoutPending} cliente(s) sem pendências.</p> : null}
      </CardContent>
    </Card>
  );
}
