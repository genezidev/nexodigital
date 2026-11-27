import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDay } from "@/lib/labels";
import { ND_TEXT, type MetricCard } from "@/server/domain/metrics";
import type { ClickRate } from "@/server/services/links";

// Quadro da central de links (agencia e cliente). Numero ausente nunca vira zero: so aparece o que existe. A variacao so
// aparece quando o periodo anterior e equivalente; senao, "N/D" com o motivo. A taxa de cliques declara o denominador.

export interface BoardPage {
  id: string;
  title: string;
  url: string;
  active: boolean;
  buttons: { id: string; label: string; destinationUrl: string; origin: string | null; utmSource: string | null; utmMedium: string | null; utmCampaign: string | null; active: boolean }[];
}

const period = (s: string, e: string) => (s === e ? formatDay(s) : `${formatDay(s)} a ${formatDay(e)}`);
const host = (u: string) => {
  try {
    return new URL(u).host;
  } catch {
    return u;
  }
};

function Figure({ card, title }: { card: MetricCard | undefined; title: string }) {
  if (!card) {
    return (
      <div className="rounded-md border p-3">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-sm text-muted-foreground">Não informado</p>
      </div>
    );
  }
  const cmp = card.comparison;
  return (
    <div className="rounded-md border p-3" data-testid="link-figure">
      <p className="text-sm font-medium">{title}</p>
      <p className="text-2xl font-semibold" data-testid="link-value">{card.current.value.toLocaleString("pt-BR")}</p>
      <p className="text-sm text-muted-foreground">{period(card.current.periodStart, card.current.periodEnd)} · {card.source}</p>
      <p className="text-sm" data-testid="link-compare">
        {cmp.status === "OK" ? (
          <span>
            {cmp.deltaPercent > 0 ? "+" : ""}
            {cmp.deltaPercent.toLocaleString("pt-BR")}% sobre {period(cmp.previous.periodStart, cmp.previous.periodEnd)} ({cmp.previous.value.toLocaleString("pt-BR")})
          </span>
        ) : (
          <span className="text-muted-foreground">N/D · {ND_TEXT[cmp.reason]}</span>
        )}
      </p>
    </div>
  );
}

export function LinkBoard({ pages, cards, rates, actions }: { pages: BoardPage[]; cards: MetricCard[]; rates: ClickRate[]; actions?: (page: BoardPage, button: BoardPage["buttons"][number] | null) => ReactNode }) {
  const card = (pageId: string, buttonId: string | null, key: string) => cards.find((c) => c.accountId === `${pageId}:${buttonId ?? "pagina"}` && c.metricKey === key);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      {pages.map((p) => {
        const rate = rates.filter((r) => r.pageId === p.id).sort((a, b) => (a.periodEnd < b.periodEnd ? 1 : -1))[0];
        return (
          <Card key={p.id}>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                {p.title}
                {p.active ? null : <Badge variant="outline">Desativada</Badge>}
                {actions ? actions(p, null) : null}
              </CardTitle>
              <p className="text-sm">
                <a href={p.url} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-4">
                  {host(p.url)} (abre em nova aba)
                </a>
              </p>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <Figure title="Visitas à página" card={card(p.id, null, "VISITAS")} />
                <Figure title="Cliques da página" card={card(p.id, null, "CLIQUES")} />
              </div>
              {rate ? (
                <p className="text-sm" data-testid="link-rate">
                  Taxa de cliques: <strong>{rate.percent.toLocaleString("pt-BR")}%</strong> ({rate.clicks.toLocaleString("pt-BR")} cliques ÷ {rate.visits.toLocaleString("pt-BR")} visitas, {period(rate.periodStart, rate.periodEnd)}). Clique não é lead nem venda.
                </p>
              ) : null}
              {p.buttons.length > 0 ? (
                <div>
                  <h3 className="mb-2 text-sm font-semibold">Botões</h3>
                  <ul className="grid gap-3 sm:grid-cols-2">
                    {p.buttons.map((b) => (
                      <li key={b.id}>
                        <Figure title={b.label} card={card(p.id, b.id, "CLIQUES")} />
                        <p className="mt-1 text-xs text-muted-foreground">
                          Destino: {host(b.destinationUrl)}
                          {b.origin ? ` · origem: ${b.origin}` : ""}
                          {b.utmSource || b.utmMedium || b.utmCampaign ? ` · UTM: ${[b.utmSource, b.utmMedium, b.utmCampaign].map((u) => u ?? "-").join(" / ")}` : ""}
                          {b.active ? "" : " · desativado"}
                        </p>
                        {actions ? <div className="mt-1">{actions(p, b)}</div> : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
