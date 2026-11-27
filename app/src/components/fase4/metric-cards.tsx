import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDay } from "@/lib/labels";
import { metricDef, ND_TEXT, ORIGIN_LABEL, type MetricCard } from "@/server/domain/metrics";

// Cartoes de indicadores (agencia e cliente). O valor ausente nunca vira zero: so aparece o que existe. A variacao so
// aparece quando o periodo anterior e equivalente; senao, "N/D" com o motivo escrito.

const fmt = (n: number, unit: "CONTAGEM" | "PERCENTUAL") => (unit === "PERCENTUAL" ? `${n.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%` : n.toLocaleString("pt-BR"));
const period = (s: string, e: string) => (s === e ? formatDay(s) : `${formatDay(s)} a ${formatDay(e)}`);

export function MetricCards({ cards, accountLabel }: { cards: MetricCard[]; accountLabel: (id: string) => string }) {
  return (
    <ul className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Indicadores">
      {cards.map((c) => {
        const def = metricDef(c.metricKey);
        if (!def) return null;
        const cmp = c.comparison;
        const up = cmp.status === "OK" && cmp.deltaPercent > 0;
        const down = cmp.status === "OK" && cmp.deltaPercent < 0;
        return (
          <li key={`${c.accountId}|${c.metricKey}|${c.source}|${c.origin}`}>
            <Card className="h-full">
              <CardHeader>
                <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                  {def.label}
                  {c.origin !== "NAO_INFORMADO" ? <Badge variant="outline">{ORIGIN_LABEL[c.origin]}</Badge> : null}
                </CardTitle>
                <p className="text-sm text-muted-foreground">{accountLabel(c.accountId)}</p>
              </CardHeader>
              <CardContent className="flex flex-col gap-2">
                <p className="text-3xl font-semibold" data-testid="metric-value">{fmt(c.current.value, def.unit)}</p>
                <p className="text-sm text-muted-foreground">{period(c.current.periodStart, c.current.periodEnd)} · {c.source}</p>
                <p className="flex items-center gap-1 text-sm" data-testid="metric-compare">
                  {cmp.status === "OK" ? (
                    <>
                      {up ? <ArrowUpRight aria-hidden="true" className="size-4 text-success" /> : down ? <ArrowDownRight aria-hidden="true" className="size-4 text-destructive" /> : <Minus aria-hidden="true" className="size-4" />}
                      <span>
                        {cmp.deltaPercent > 0 ? "+" : ""}
                        {cmp.deltaPercent.toLocaleString("pt-BR")}% sobre {period(cmp.previous.periodStart, cmp.previous.periodEnd)} ({fmt(cmp.previous.value, def.unit)})
                      </span>
                    </>
                  ) : (
                    <span className="text-muted-foreground">N/D · {ND_TEXT[cmp.reason]}</span>
                  )}
                </p>
                <p className="text-xs text-muted-foreground">{def.definition}</p>
              </CardContent>
            </Card>
          </li>
        );
      })}
    </ul>
  );
}
