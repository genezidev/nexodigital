import type { Metadata } from "next";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { NoActiveClient } from "@/components/app/portal-gate";
import { PostsBoard } from "@/components/app/posts-board";
import { parsePostFilters } from "@/lib/post-filters";
import { getDb } from "@/server/db/client";
import { contentPortalOut, cyclePortalOut } from "@/server/http/dto-fase2";
import { loadPortalScope, one, type SearchParams } from "@/server/page-data";
import { pageCyclesFor, pagePublishedPostsFor } from "@/server/services/queries";

export const metadata: Metadata = { title: "Meus posts" };

const crumbs = [{ label: "Início", href: "/portal" }, { label: "Meus posts" }];
const PAGE_SIZE = 20;

export default async function PortalPostsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const loaded = await guarded("/portal", async () => {
    const params = await searchParams;
    const scope = await loadPortalScope();
    if (!scope.active) return { scope, data: null };
    const filters = parsePostFilters((name) => one(params, name));
    const r = await pagePublishedPostsFor(getDb(), scope.active.ctx, { ...filters, pageSize: PAGE_SIZE });
    const cycles = (await pageCyclesFor(getDb(), scope.active.ctx, { page: 1, pageSize: 60, dir: "desc" })).items.map((c) => cyclePortalOut.parse(c));
    return { scope, data: { filters, cycles, items: r.items.map((i) => contentPortalOut.parse(i)), total: r.total } };
  });
  if (!loaded.ok) return loaded.view;
  const { scope, data } = loaded.data;
  if (!scope.active || !data) return <NoActiveClient crumbs={crumbs} title="Meus posts" />;
  return (
    <>
      <PageHeader crumbs={crumbs} title="Meus posts" description="O que já foi publicado. Bônus é o que a agência entregou além do pacote." />
      <PostsBoard {...data} basePath="/portal/posts" timeZone={scope.active.timezone} pageSize={PAGE_SIZE} />
    </>
  );
}
