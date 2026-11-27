import { Link2 } from "lucide-react";
import type { Metadata } from "next";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { NoActiveClient } from "@/components/app/portal-gate";
import { EmptyState } from "@/components/app/states";
import { LinkBoard } from "@/components/fase4/link-board";
import { formatDay } from "@/lib/labels";
import { getDb } from "@/server/db/client";
import { loadPortalScope } from "@/server/page-data";
import { loadLinks } from "@/server/services/links";

export const metadata: Metadata = { title: "Central de links" };

const crumbs = [{ label: "Início", href: "/portal" }, { label: "Central de links" }];

// Dono e colaborador veem so o PUBLICADO (a RLS esconde rascunho). Sem numero publicado, sem quadro.
export default async function PortalLinksPage() {
  const loaded = await guarded("/portal", async () => {
    const scope = await loadPortalScope();
    return { scope, data: scope.active ? await loadLinks(getDb(), scope.active.ctx) : null };
  });
  if (!loaded.ok) return loaded.view;
  const { scope, data } = loaded.data;
  if (!scope.active || !data) return <NoActiveClient crumbs={crumbs} title="Central de links" />;
  const pages = data.pages.filter((p) => p.active).map((p) => ({ ...p, buttons: p.buttons.filter((b) => b.active) }));
  return (
    <>
      <PageHeader crumbs={crumbs} title="Central de links" description={scope.active.name} />
      {data.rows.length === 0 ? (
        <EmptyState icon={Link2} title="Nenhum número de links publicado" description="Quando a agência publicar os números da página de links, eles aparecem aqui, com a comparação e a fonte." />
      ) : (
        <>
          <p className="mb-4 text-sm text-muted-foreground">
            {data.updatedAt ? `Atualizado em ${formatDay(data.updatedAt.slice(0, 10))}. ` : ""}A variação só aparece quando o período anterior é equivalente (mesmo tamanho e mesma fonte). “N/D” quer dizer que não há base justa para comparar.
          </p>
          <LinkBoard pages={pages} cards={data.cards} rates={data.rates} />
        </>
      )}
    </>
  );
}
