import { Images, LayoutGrid, List, Search } from "lucide-react";
import Link from "next/link";
import { FilterForm, FilterSelect } from "@/components/app/client-scope-bar";
import { ExternalLink } from "@/components/app/external-link";
import { Pagination } from "@/components/app/pagination";
import { PostPreview } from "@/components/app/post-preview";
import { EmptyState } from "@/components/app/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cycleLabel, type CyclePeriod } from "@/lib/cycle-period";
import { instagramEmbedUrl } from "@/lib/instagram";
import { CHANNEL_LABEL, FORMAT_LABEL, formatDay, todayIsoIn } from "@/lib/labels";
import type { PostFilters } from "@/lib/post-filters";

// "Meus posts" (spec 0012): a mesma tela para o cliente e para a agencia. Lista (padrao) ou cards; previa em janela.

export interface PostItem {
  id: string;
  title: string;
  format: string;
  channel: string;
  publishedAt: string | null;
  publicationUrl: string | null;
  bonus: boolean;
}

export function PostsBoard({
  items,
  total,
  filters,
  cycles,
  basePath,
  clientId,
  timeZone,
  pageSize,
}: {
  items: PostItem[];
  total: number;
  filters: PostFilters;
  cycles: (CyclePeriod & { id: string })[];
  basePath: string;
  /** Na agencia, o cliente escolhido; no portal, ausente. */
  clientId?: string;
  timeZone: string;
  pageSize: number;
}) {
  const filtered = !!(filters.kind || filters.cycleId || filters.format || filters.q);
  const kept = { ...(clientId ? { client: clientId } : {}), tipo: filters.kind, cycle: filters.cycleId, format: filters.format, view: filters.view === "cards" ? "cards" : undefined };
  const href = (view: "lista" | "cards") => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...kept, q: filters.q, view: view === "cards" ? "cards" : undefined })) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  const detail = (id: string) => (clientId ? `/admin/contents/${id}?client=${clientId}` : `/portal/contents/${id}`);
  const cards = filters.view === "cards";

  return (
    <>
      <FilterForm action={basePath} clientId={clientId}>
        {cards ? <input type="hidden" name="view" value="cards" /> : null}
        <div className="flex min-w-[12rem] flex-1 flex-col gap-2 sm:max-w-xs">
          <Label htmlFor="q">Buscar pelo título</Label>
          <Input id="q" name="q" type="search" defaultValue={filters.q ?? ""} maxLength={100} />
        </div>
        <FilterSelect name="tipo" label="Tipo" value={filters.kind} options={[{ value: "pacote", label: "Do pacote" }, { value: "bonus", label: "Bônus" }]} />
        <FilterSelect name="cycle" label="Ciclo" value={filters.cycleId} options={cycles.map((c) => ({ value: c.id, label: cycleLabel(c) }))} />
        <FilterSelect name="format" label="Formato" value={filters.format} options={Object.entries(FORMAT_LABEL).map(([value, label]) => ({ value, label }))} />
      </FilterForm>

      <div className="mb-4 flex flex-wrap items-center gap-2" role="group" aria-label="Forma de exibir">
        <Button asChild size="sm" variant={cards ? "outline" : "secondary"}>
          <Link href={href("lista")} aria-current={cards ? undefined : "true"}>
            <List aria-hidden="true" /> Lista
          </Link>
        </Button>
        <Button asChild size="sm" variant={cards ? "secondary" : "outline"}>
          <Link href={href("cards")} aria-current={cards ? "true" : undefined}>
            <LayoutGrid aria-hidden="true" /> Cards
          </Link>
        </Button>
        <span className="text-sm text-muted-foreground">{total === 1 ? "1 publicação" : `${total} publicações`}</span>
      </div>

      {total === 0 ? (
        filtered ? (
          <EmptyState icon={Search} title="Nenhuma publicação encontrada" description="Nada corresponde aos filtros escolhidos.">
            <Button asChild variant="outline">
              <Link href={clientId ? `${basePath}?client=${clientId}` : basePath}>Limpar filtros</Link>
            </Button>
          </EmptyState>
        ) : (
          <EmptyState icon={Images} title="Nenhuma publicação ainda" description="Quando houver uma publicação com link, ela aparece aqui." />
        )
      ) : (
        <>
          <ul className={cards ? "grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2 xl:grid-cols-3" : "flex flex-col divide-y rounded-xl border bg-card"}>
            {items.map((c) => {
              const embed = instagramEmbedUrl(c.publicationUrl);
              return (
                <li key={c.id} data-testid="post-card" className={cards ? "flex h-full flex-col justify-between gap-3 rounded-xl border bg-card p-4" : "flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between"}>
                  <div className="flex min-w-0 flex-col gap-1">
                    <div>
                      <Badge variant={c.bonus ? "warning" : "outline"}>{c.bonus ? "Bônus" : "Do pacote"}</Badge>
                    </div>
                    <Link href={detail(c.id)} className="font-semibold break-words underline-offset-4 hover:underline">
                      {c.title}
                    </Link>
                    <p className="text-sm text-muted-foreground">
                      {c.publishedAt ? `Publicada em ${formatDay(todayIsoIn(timeZone, new Date(c.publishedAt)))} · ` : ""}
                      {CHANNEL_LABEL[c.channel] ?? c.channel} · {FORMAT_LABEL[c.format] ?? c.format}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-3">
                    {c.publicationUrl ? (
                      <span className="text-sm">
                        <ExternalLink href={c.publicationUrl} label="Abrir a publicação" />
                      </span>
                    ) : null}
                    {embed ? <PostPreview src={embed} title={c.title} /> : null}
                  </div>
                </li>
              );
            })}
          </ul>
          <Pagination basePath={basePath} page={filters.page} pageSize={pageSize} total={total} q={filters.q} params={kept} />
        </>
      )}
    </>
  );
}
