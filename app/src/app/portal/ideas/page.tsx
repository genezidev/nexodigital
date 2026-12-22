import type { Metadata } from "next";
import { IdeasBoard } from "@/components/app/ideas-board";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { NoActiveClient } from "@/components/app/portal-gate";
import { parseIdeaFilters } from "@/lib/ideas";
import { getDb } from "@/server/db/client";
import { cyclePortalOut } from "@/server/http/dto-fase2";
import { loadPortalScope, one, type SearchParams } from "@/server/page-data";
import { pageIdeas } from "@/server/services/ideas";
import { pageCyclesFor } from "@/server/services/queries";

export const metadata: Metadata = { title: "Banco de ideias" };

const crumbs = [{ label: "Início", href: "/portal" }, { label: "Banco de ideias" }];
const PAGE_SIZE = 20;

export default async function PortalIdeasPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const loaded = await guarded("/portal", async () => {
    const params = await searchParams;
    const scope = await loadPortalScope();
    if (!scope.active) return { scope, data: null };
    const filters = parseIdeaFilters((name) => one(params, name));
    const r = await pageIdeas(getDb(), scope.active.ctx, { ...filters, pageSize: PAGE_SIZE });
    const cycles = (await pageCyclesFor(getDb(), scope.active.ctx, { page: 1, pageSize: 60, dir: "desc" })).items.map((c) => cyclePortalOut.parse(c));
    return { scope, data: { filters, cycles, ...r } };
  });
  if (!loaded.ok) return loaded.view;
  const { scope, data } = loaded.data;
  if (!scope.active || !data) return <NoActiveClient crumbs={crumbs} title="Banco de ideias" />;
  return (
    <>
      <PageHeader crumbs={crumbs} title="Banco de ideias" description="Referências do Instagram para inspirar os próximos conteúdos." />
      <IdeasBoard {...data} basePath="/portal/ideas" pageSize={PAGE_SIZE} />
    </>
  );
}
