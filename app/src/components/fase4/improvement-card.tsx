import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDay } from "@/lib/labels";
import { CATEGORY_LABEL, STATUS_LABEL } from "@/server/domain/improvement-state";
import type { ImprovementDto } from "@/server/services/improvements";

// Cartao de melhoria (agencia e cliente). Esperado e observado aparecem em blocos separados e rotulados, para ninguem tomar
// uma expectativa por resultado. Evidencia sempre por link externo (abre em nova aba).

const host = (u: string) => {
  try {
    return new URL(u).host;
  } catch {
    return u;
  }
};

export function ImprovementCard({ i, agency, actions }: { i: ImprovementDto; agency: boolean; actions?: ReactNode }) {
  return (
    <Card data-testid="improvement-card">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          {i.title}
          <Badge variant="outline">{CATEGORY_LABEL[i.category]}</Badge>
          {agency ? (
            <>
              <Badge variant={i.status === "CONCLUIDA" ? "success" : i.status === "CANCELADA" ? "outline" : "warning"}>{STATUS_LABEL[i.status]}</Badge>
              <Badge variant={i.visibility === "COMPARTILHADO" ? "success" : "outline"}>{i.visibility === "COMPARTILHADO" ? "Compartilhada" : "Interna"}</Badge>
            </>
          ) : null}
        </CardTitle>
        <p className="text-sm text-muted-foreground">{i.status === "CONCLUIDA" && i.completedAt ? `Concluída em ${formatDay(i.completedAt.slice(0, 10))}` : `Data: ${formatDay(i.occurredOn)}`}</p>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <p className="text-sm whitespace-pre-wrap">{i.description}</p>
        {i.expectedBenefit ? (
          <div>
            <h3 className="text-sm font-semibold">Benefício esperado</h3>
            <p className="text-sm whitespace-pre-wrap">{i.expectedBenefit}</p>
          </div>
        ) : null}
        {i.observedBenefit ? (
          <div>
            <h3 className="text-sm font-semibold">Benefício observado</h3>
            <p className="text-sm whitespace-pre-wrap">{i.observedBenefit}</p>
          </div>
        ) : null}
        {i.evidence.length > 0 ? (
          <div>
            <h3 className="text-sm font-semibold">Evidências</h3>
            <ul className="list-disc pl-5 text-sm">
              {i.evidence.map((e) => (
                <li key={e.id}>
                  <a href={e.url} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-4">
                    {e.label ?? host(e.url)} (abre em nova aba)
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ) : agency && i.status === "CONCLUIDA" ? (
          <p className="text-sm text-muted-foreground">Sem evidência anexada.</p>
        ) : null}
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </CardContent>
    </Card>
  );
}
