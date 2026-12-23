import { LayoutGrid, Lightbulb, List, Search } from "lucide-react";
import Link from "next/link";
import { FilterForm, FilterSelect } from "@/components/app/client-scope-bar";
import { ExternalLink } from "@/components/app/external-link";
import { DeleteIdeaDialog, IdeaFormDialog, UseIdeaDialog, type Option } from "@/components/app/idea-forms";
import { Pagination } from "@/components/app/pagination";
import { PostPreview } from "@/components/app/post-preview";
import { EmptyState } from "@/components/app/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cycleLabel, type CyclePeriod } from "@/lib/cycle-period";
import { IDEA_FORMAT_LABEL, IDEA_FORMATS, type IdeaFilters } from "@/lib/ideas";
import { instagramEmbedUrl } from "@/lib/instagram";
import type { IdeaItem } from "@/server/services/ideas";

// Banco de ideias (spec 0012): a mesma tela para o cliente e para a agencia. Lista (padrao) ou cards; previa em janela.

export function IdeasBoard({
  items,
  total,
  filters,
  cycles,
  contents,
  basePath,
  clientId,
  pageSize,
}: {
  items: IdeaItem[];
  total: number;
  filters: IdeaFilters;
  cycles: (CyclePeriod & { id: string })[];
  /** Pecas para ligar a uma ideia usada (so na agencia). */
  contents?: Option[];
  basePath: string;
  clientId?: string;
  pageSize: number;
}) {
  const filtered = !!(filters.status || filters.format || filters.cycleId || filters.by || filters.q);
  const kept = { ...(clientId ? { client: clientId } : {}), situacao: filters.status, format: filters.format, cycle: filters.cycleId, quem: filters.by, view: filters.view === "cards" ? "cards" : undefined };
  const href = (view: "lista" | "cards") => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...kept, q: filters.q, view: view === "cards" ? "cards" : undefined })) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  const cards = filters.view === "cards";
  const cycleOptions = cycles.map((c) => ({ value: c.id, label: cycleLabel(c) }));
  const cycleName = new Map(cycleOptions.map((c) => [c.value, c.label]));

  return (
    <>
      <div className="mb-4">
        <IdeaFormDialog clientId={clientId} cycles={cycleOptions} defaultCycle={filters.cycleId} />
      </div>
      <FilterForm action={basePath} clientId={clientId}>
        {cards ? <input type="hidden" name="view" value="cards" /> : null}
        <div className="flex min-w-[12rem] flex-1 flex-col gap-2 sm:max-w-xs">
          <Label htmlFor="q">Buscar</Label>
          <Input id="q" name="q" type="search" defaultValue={filters.q ?? ""} maxLength={100} />
        </div>
        <FilterSelect name="situacao" label="Situação" all="Todas" value={filters.status} options={[{ value: "disponivel", label: "Disponíveis" }, { value: "usada", label: "Usadas" }]} />
        <FilterSelect name="format" label="Formato" value={filters.format} options={IDEA_FORMATS.map((v) => ({ value: v, label: IDEA_FORMAT_LABEL[v] }))} />
        <FilterSelect name="cycle" label="Ciclo" value={filters.cycleId} options={cycleOptions} />
        <FilterSelect name="quem" label="Quem cadastrou" value={filters.by} options={[{ value: "AGENCY", label: "Agência" }, { value: "CLIENT", label: "Cliente" }]} />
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
        <span className="text-sm text-muted-foreground">{total === 1 ? "1 ideia" : `${total} ideias`}</span>
      </div>

      {total === 0 ? (
        filtered ? (
          <EmptyState icon={Search} title="Nenhuma ideia encontrada" description="Nada corresponde aos filtros escolhidos.">
            <Button asChild variant="outline">
              <Link href={clientId ? `${basePath}?client=${clientId}` : basePath}>Limpar filtros</Link>
            </Button>
          </EmptyState>
        ) : (
          <EmptyState icon={Lightbulb} title="Nenhuma ideia ainda" description="Use Nova ideia para guardar um link do Instagram que vale como inspiração." />
        )
      ) : (
        <>
          <ul className={cards ? "grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2 xl:grid-cols-3" : "flex flex-col divide-y rounded-xl border bg-card"}>
            {items.map((i) => {
              const embed = instagramEmbedUrl(i.url);
              return (
                <li key={i.id} data-testid="idea-card" className={cards ? "flex h-full flex-col justify-between gap-3 rounded-xl border bg-card p-4" : "flex flex-col gap-2 px-4 py-3"}>
                  {/* Na lista o texto ocupa a linha toda e e cortado: o completo aparece nos cards e ao editar. */}
                  <div className="flex min-w-0 flex-col gap-1">
                    <div className={cards ? "flex flex-col gap-1" : "flex min-w-0 flex-wrap items-center gap-2"}>
                      <div className="flex flex-wrap gap-2">
                        <Badge variant={i.used ? "outline" : "warning"}>{i.used ? "Usada" : "Disponível"}</Badge>
                        <Badge variant="outline">{IDEA_FORMAT_LABEL[i.format]}</Badge>
                      </div>
                      <h2 className={cards ? "font-semibold break-words" : "line-clamp-1 min-w-[12rem] flex-1 font-semibold [overflow-wrap:anywhere]"} title={cards ? undefined : i.title}>
                        {i.title}
                      </h2>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {i.mine ? "Cadastrada por você" : i.byAgency ? "Cadastrada pela agência" : "Cadastrada pelo cliente"}
                      {i.cycleId && cycleName.has(i.cycleId) ? ` · ${cycleName.get(i.cycleId)}` : ""}
                      {i.contentId ? (
                        <>
                          {" · Virou a peça "}
                          <Link className="underline underline-offset-4" href={clientId ? `/admin/contents/${i.contentId}?client=${clientId}` : `/portal/contents/${i.contentId}`}>
                            {i.contentTitle}
                          </Link>
                        </>
                      ) : null}
                    </p>
                    {i.note ? <p className={cards ? "text-sm break-words whitespace-pre-line" : "line-clamp-1 text-sm [overflow-wrap:anywhere] text-muted-foreground"}>{i.note}</p> : null}
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <span className="mr-1 text-sm">
                      <ExternalLink href={i.url} label="Abrir no Instagram" />
                    </span>
                    {embed ? <PostPreview src={embed} title={i.title} /> : null}
                    {clientId ? <UseIdeaDialog clientId={clientId} id={i.id} title={i.title} used={i.used} contents={contents ?? []} /> : null}
                    {i.canChange ? (
                      <>
                        <IdeaFormDialog key={`${i.url}${i.title}${i.format}${i.cycleId}${i.note}`} clientId={clientId} cycles={cycleOptions} idea={i} />
                        <DeleteIdeaDialog clientId={clientId} id={i.id} title={i.title} />
                      </>
                    ) : null}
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
