import { Images } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink } from "@/components/app/external-link";
import { guarded } from "@/components/app/page-error";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { NoActiveClient } from "@/components/app/portal-gate";
import { PostPreview } from "@/components/app/post-preview";
import { EmptyState } from "@/components/app/states";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { instagramEmbedUrl } from "@/lib/instagram";
import { CHANNEL_LABEL, FORMAT_LABEL, formatDay, todayIsoIn } from "@/lib/labels";
import { getDb } from "@/server/db/client";
import { contentPortalOut } from "@/server/http/dto-fase2";
import { loadPortalScope, one, type SearchParams } from "@/server/page-data";
import { pagePublishedPostsFor } from "@/server/services/queries";

export const metadata: Metadata = { title: "Meus posts" };

const crumbs = [{ label: "Início", href: "/portal" }, { label: "Meus posts" }];
const PAGE_SIZE = 12;

export default async function PortalPostsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const loaded = await guarded("/portal", async () => {
    const params = await searchParams;
    const scope = await loadPortalScope();
    if (!scope.active) return { scope, data: null };
    const asked = Number(one(params, "page") ?? 1);
    const page = Number.isInteger(asked) && asked > 0 && asked <= 10_000 ? asked : 1;
    const r = await pagePublishedPostsFor(getDb(), scope.active.ctx, { page, pageSize: PAGE_SIZE });
    return { scope, data: { page, items: r.items.map((i) => contentPortalOut.parse(i)), total: r.total } };
  });
  if (!loaded.ok) return loaded.view;
  const { scope, data } = loaded.data;
  if (!scope.active || !data) return <NoActiveClient crumbs={crumbs} title="Meus posts" />;
  const tz = scope.active.timezone;
  return (
    <>
      <PageHeader crumbs={crumbs} title="Meus posts" description="O que já foi publicado, com a prévia e o link de cada publicação." />
      {data.total === 0 ? (
        <EmptyState icon={Images} title="Nenhuma publicação ainda" description="Quando a agência registrar uma publicação com link, ela aparece aqui." />
      ) : (
        <>
          <ul className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-2">
            {data.items.map((c) => {
              const embed = instagramEmbedUrl(c.publicationUrl);
              return (
                <li key={c.id}>
                  <Card data-testid="post-card">
                    <CardHeader>
                      <CardTitle className="break-words">
                        <Link href={`/portal/contents/${c.id}`} className="underline-offset-4 hover:underline">
                          {c.title}
                        </Link>
                      </CardTitle>
                      <CardDescription>
                        {c.publishedAt ? `Publicada em ${formatDay(todayIsoIn(tz, new Date(c.publishedAt)))} · ` : ""}
                        {CHANNEL_LABEL[c.channel] ?? c.channel} · {FORMAT_LABEL[c.format] ?? c.format}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-3">
                      {c.publicationUrl ? (
                        <p className="text-sm">
                          <ExternalLink href={c.publicationUrl} label="Abrir a publicação" />
                        </p>
                      ) : null}
                      {c.registeredPublished ? <p className="text-sm text-muted-foreground">Registrada pela agência depois de publicada, sem aprovação no portal.</p> : null}
                      {embed ? <PostPreview src={embed} title={c.title} /> : null}
                    </CardContent>
                  </Card>
                </li>
              );
            })}
          </ul>
          <Pagination basePath="/portal/posts" page={data.page} pageSize={PAGE_SIZE} total={data.total} params={{}} />
        </>
      )}
    </>
  );
}
