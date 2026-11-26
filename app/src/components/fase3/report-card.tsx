import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDay } from "@/lib/labels";
import type { ReportDto } from "@/server/services/reports";

const KIND: Record<string, string> = { MENSAL: "Mensal", AUDITORIA_INICIAL: "Auditoria inicial", OUTRO: "Outro" };
const STATUS: Record<string, string> = { RASCUNHO: "Rascunho", PUBLICADA: "Publicado", SUBSTITUIDA: "Substituído" };

function Block({ title, text }: { title: string; text: string | null }) {
  if (!text) return null;
  return (
    <div>
      <h3 className="mb-1 text-sm font-semibold">{title}</h3>
      <p className="text-sm whitespace-pre-wrap">{text}</p>
    </div>
  );
}

/** Relatorio (agencia ou cliente): conteudo da versao atual + retrato das entregas do mes, quando existe. */
export function ReportCard({ r, actions }: { r: ReportDto; actions?: ReactNode }) {
  const c = r.current;
  const snap = c.deliverySnapshot;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {r.title}
          <Badge variant="outline">{KIND[r.kind] ?? r.kind}</Badge>
          <Badge variant={c.status === "PUBLICADA" ? "success" : "warning"}>
            {STATUS[c.status] ?? c.status} · v{c.number}
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">
          Período: {formatDay(c.periodStart)} a {formatDay(c.periodEnd)}
          {c.publishedAt ? ` · publicado em ${formatDay(c.publishedAt)}` : ""}
        </p>
        <Block title="Resumo executivo" text={c.summary} />
        {snap ? (
          <p className="rounded-md border bg-muted p-3 text-sm" data-testid="report-delivery">
            <strong>Entregas do mês:</strong> {snap.published ?? 0} publicadas de {snap.quota ?? 0} previstas no plano ({snap.produced ?? 0} produzidas, {snap.approved ?? 0} aprovadas).
          </p>
        ) : null}
        <Block title="Destaques" text={c.highlights} />
        <Block title="Limitações" text={c.limitations} />
        <Block title="Aprendizados" text={c.learnings} />
        <Block title="Próximos passos" text={c.nextSteps} />
        {c.documentUrl ? (
          <p className="text-sm">
            PDF:{" "}
            <a href={c.documentUrl} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-4">
              {new URL(c.documentUrl).host} (abre em nova aba)
            </a>
          </p>
        ) : null}
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </CardContent>
    </Card>
  );
}
