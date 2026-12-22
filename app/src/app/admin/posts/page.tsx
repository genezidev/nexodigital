import type { Metadata } from "next";
import { ClientScopeBar, NoClientSelected } from "@/components/app/client-scope-bar";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { PostsBoard } from "@/components/app/posts-board";
import { parsePostFilters } from "@/lib/post-filters";
import { getDb } from "@/server/db/client";
import { contentPortalOut, cycleAgencyOut } from "@/server/http/dto-fase2";
import { loadAdminScope, one, type SearchParams } from "@/server/page-data";
import { pageCyclesFor, pagePublishedPostsFor } from "@/server/services/queries";

export const metadata: Metadata = { title: "Meus posts" };

const crumbs = [{ label: "Painel", href: "/admin" }, { label: "Meus posts" }];
const PAGE_SIZE = 20;

export default async function AdminPostsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const loaded = await guarded("/admin", async () => {
    const params = await searchParams;
    const scope = await loadAdminScope(params);
    if (!scope.selected) return { scope, data: null };
    const ctx = scope.selected.ctx;
    const filters = parsePostFilters((name) => one(params, name));
    const r = await pagePublishedPostsFor(getDb(), ctx, { ...filters, pageSize: PAGE_SIZE });
    const cycles = (await pageCyclesFor(getDb(), ctx, { page: 1, pageSize: 60, dir: "desc" })).items.map((c) => cycleAgencyOut.parse(c));
    // Mesmo formato enxuto do portal: a tela mostra o que o cliente ve. So o que e compartilhado aparece para ele.
    return { scope, data: { filters, cycles, items: r.items.map((i) => contentPortalOut.parse(i)), total: r.total } };
  });
  if (!loaded.ok) return loaded.view;
  const { scope, data } = loaded.data;
  const sel = scope.selected;
  return (
    <>
      <PageHeader crumbs={crumbs} title="Meus posts" description={sel ? `Como ${sel.name} vê as publicações.` : "Veja as publicações como o cliente vê."} />
      <ClientScopeBar action="/admin/posts" clients={scope.clients} selectedId={sel?.id} />
      {sel && data ? <PostsBoard {...data} basePath="/admin/posts" clientId={sel.id} timeZone={sel.timezone} pageSize={PAGE_SIZE} /> : <NoClientSelected />}
    </>
  );
}
