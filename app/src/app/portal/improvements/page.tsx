import { Sparkles } from "lucide-react";
import type { Metadata } from "next";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { NoActiveClient } from "@/components/app/portal-gate";
import { EmptyState } from "@/components/app/states";
import { ImprovementCard } from "@/components/fase4/improvement-card";
import { getDb } from "@/server/db/client";
import { CATEGORY_LABEL, type ImprovementCategory } from "@/server/domain/improvement-state";
import { loadPortalScope } from "@/server/page-data";
import { loadImprovements } from "@/server/services/improvements";

export const metadata: Metadata = { title: "Melhorias" };

const crumbs = [{ label: "Início", href: "/portal" }, { label: "Melhorias" }];

// Dono e colaborador veem a melhoria COMPARTILHADA e nao cancelada (a RLS esconde o resto, inclusive evidencias das escondidas).
export default async function PortalImprovementsPage() {
  const loaded = await guarded("/portal", async () => {
    const scope = await loadPortalScope();
    return { scope, items: scope.active ? await loadImprovements(getDb(), scope.active.ctx) : [] };
  });
  if (!loaded.ok) return loaded.view;
  const { scope, items } = loaded.data;
  if (!scope.active) return <NoActiveClient crumbs={crumbs} title="Melhorias" />;
  const order: ImprovementCategory[] = ["CONTRATADO", "BONUS", "ADICIONAL"];
  return (
    <>
      <PageHeader crumbs={crumbs} title="Melhorias" description={scope.active.name} />
      {items.length === 0 ? (
        <EmptyState icon={Sparkles} title="Nenhuma melhoria compartilhada ainda" description="Quando a agência compartilhar uma melhoria, ela aparece aqui, com a situação, o que será ou foi feito e as evidências." />
      ) : (
        <div className="flex flex-col gap-8">
          {order.map((c) => {
            const list = items.filter((i) => i.category === c);
            if (list.length === 0) return null;
            return (
              <section key={c} aria-labelledby={`cat-${c}`}>
                <h2 id={`cat-${c}`} className="mb-3 text-lg font-semibold">{CATEGORY_LABEL[c]}</h2>
                <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
                  {list.map((i) => (
                    <ImprovementCard key={i.id} i={i} agency={false} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
