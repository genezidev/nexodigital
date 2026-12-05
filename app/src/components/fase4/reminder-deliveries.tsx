import { Alert, AlertDescription } from "@/components/ui/alert";

// Spec 0011: o que aconteceu com o ultimo envio. "Aceito" e o servico de notificacao do aparelho ter recebido; nao prova que a
// pessoa viu. "Abriu" e a leitura no sino.

interface Person {
  person: string;
  readAt: string | null;
  push: "PENDING" | "SENT" | "FAILED" | "SKIPPED" | null;
}

const PUSH_TEXT: Record<string, string> = {
  SENT: "aparelho: aviso aceito",
  PENDING: "aparelho: na fila",
  FAILED: "aparelho: falhou",
  SKIPPED: "aparelho: não enviado (sem aparelho ativo ou já lido)",
};

export function ReminderDeliveries({ sentCount, sentAt, recipients, people }: { sentCount: number; sentAt: string; recipients: number; people: Person[] }) {
  const read = people.filter((p) => p.readAt).length;
  const pushed = people.filter((p) => p.push === "SENT").length;
  return (
    <div className="flex flex-col gap-2 text-sm" data-testid="reminder-deliveries">
      <p className="text-muted-foreground">
        Enviado {sentCount} {sentCount === 1 ? "vez" : "vezes"}. Último envio em {sentAt}: {recipients} {recipients === 1 ? "pessoa avisada" : "pessoas avisadas"}, {read} {read === 1 ? "abriu" : "abriram"} no sino,{" "}
        {pushed} com aviso aceito no aparelho.
      </p>
      {recipients === 0 ? (
        <Alert variant="destructive">
          <AlertDescription>Ninguém recebeu este lembrete. Confira em Usuários se o cliente tem pessoa com convite aceito e ativa.</AlertDescription>
        </Alert>
      ) : null}
      {people.length > 0 ? (
        <details>
          <summary className="cursor-pointer font-medium">Quem recebeu</summary>
          <ul className="mt-2 flex flex-col gap-1">
            {people.map((p, i) => (
              <li key={i} className="break-words">
                <span className="font-medium">{p.person}</span>
                <span className="text-muted-foreground">
                  {" "}
                  · {p.readAt ? `abriu em ${p.readAt}` : "ainda não abriu"} · {p.push ? PUSH_TEXT[p.push] : "sem aparelho com notificação ativa"}
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
