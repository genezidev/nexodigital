import type { Metadata } from "next";
import { ClientScopeBar, NoClientSelected } from "@/components/app/client-scope-bar";
import { IdeasBoard } from "@/components/app/ideas-board";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { parseIdeaFilters } from "@/lib/ideas";
import { getDb } from "@/server/db/client";
import { cycleAgencyOut } from "@/server/http/dto-fase2";
import { loadAdminScope, one, type SearchParams } from "@/server/page-data";
import { pageIdeas } from "@/server/services/ideas";
import { pageContentsFor, pageCyclesFor } from "@/server/services/queries";

export const metadata: Metadata = { title: "Banco de ideias" };

const crumbs = [{ label: "Painel", href: "/admin" }, { label: "Banco de ideias" }];
const PAGE_SIZE = 20;

export default async function AdminIdeasPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const loaded = await guarded("/admin", async () => {
    const params = await searchParams;
    const scope = await loadAdminScope(params);
    if (!scope.selected) return { scope, data: null };
    const ctx = scope.selected.ctx;
    const filters = parseIdeaFilters((name) => one(params, name));
    const r = await pageIdeas(getDb(), ctx, { ...filters, pageSize: PAGE_SIZE });
    const cycles = (await pageCyclesFor(getDb(), ctx, { page: 1, pageSize: 60, dir: "desc" })).items.map((c) => cycleAgencyOut.parse(c));
    const contents = (await pageContentsFor(getDb(), ctx, { page: 1, pageSize: 100, sort: "createdAt", dir: "desc" })).items.map((c) => ({ value: c.id, label: c.title }));
    return { scope, data: { filters, cycles, contents, ...r } };
  });
  if (!loaded.ok) return loaded.view;
  const { scope, data } = loaded.data;
  const sel = scope.selected;
  return (
    <>
      <PageHeader crumbs={crumbs} title="Banco de ideias" description="Referências do Instagram para inspirar os próximos conteúdos." />
      <ClientScopeBar action="/admin/ideas" clients={scope.clients} selectedId={sel?.id} />
      {sel && data ? <IdeasBoard {...data} basePath="/admin/ideas" clientId={sel.id} pageSize={PAGE_SIZE} /> : <NoClientSelected />}
    </>
  );
}
