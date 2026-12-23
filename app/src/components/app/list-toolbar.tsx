import { LayoutGrid, List } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import type { ListParams } from "@/lib/list-view";
import { addMonths, previousWeek, weekStart, type Period } from "@/lib/period";

// Busca, periodo e forma de exibir (spec 0011, lote 4). So links e formularios GET: funciona sem JavaScript.

type Params = Record<string, string | undefined>;

export function listHref(basePath: string, params: Params): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `${basePath}?${s}` : basePath;
}

/** O que a paginacao e os formularios precisam manter na URL (sem q e sem page). */
export function keptParams(list: ListParams, clientId?: string): Params {
  return { client: clientId, ...list.period.params, view: list.view === "grade" ? "grade" : undefined };
}

const Hidden = ({ values }: { values: Params }) => (
  <>
    {Object.entries(values).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
  </>
);

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} de ${ym.slice(0, 4)}`;

/** Atalhos (semana e mes), escolha de mes e datas livres. `keep` e o que continua na URL (cliente, busca, exibicao). */
export function PeriodFilter({ basePath, period, today, keep = {} }: { basePath: string; period: Period; today: string; keep?: Params }) {
  const month = today.slice(0, 7);
  const shortcuts: [string, Period["params"]][] = [
    ["Tudo", {}],
    ["Esta semana", { semana: weekStart(today) }],
    ["Semana passada", { semana: previousWeek(today) }],
    ["Este mês", { mes: month }],
    ["Mês passado", { mes: addMonths(month, -1) }],
  ];
  const months = Array.from({ length: 26 }, (_, i) => addMonths(month, 2 - i));
  if (period.params.mes && !months.includes(period.params.mes)) months.push(period.params.mes);
  const same = (p: Period["params"]) => !period.params.de && !period.params.ate && p.mes === period.params.mes && p.semana === period.params.semana;
  return (
    <section aria-label="Período" className="mb-4 flex flex-col gap-3">
      <div role="group" aria-label="Atalhos de período" className="flex flex-wrap gap-2">
        {shortcuts.map(([label, p]) => (
          <Button key={label} asChild size="sm" variant={same(p) ? "secondary" : "outline"}>
            <Link href={listHref(basePath, { ...keep, ...p })} aria-current={same(p) ? "true" : undefined}>
              {label}
            </Link>
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <form action={basePath} method="get" className="flex flex-wrap items-end gap-2">
          <Hidden values={keep} />
          <div className="flex min-w-[11rem] flex-col gap-2">
            <Label htmlFor="f-mes">Mês</Label>
            <NativeSelect key={period.params.mes ?? ""} id="f-mes" name="mes" defaultValue={period.params.mes ?? ""}>
              <option value="">Todos</option>
              {months.map((m) => (
                <option key={m} value={m}>
                  {monthLabel(m)}
                </option>
              ))}
            </NativeSelect>
          </div>
          <Button type="submit" variant="outline">
            Ver mês
          </Button>
        </form>
        <form action={basePath} method="get" className="flex flex-wrap items-end gap-2">
          <Hidden values={keep} />
          <div className="flex flex-col gap-2">
            <Label htmlFor="f-de">De</Label>
            <Input key={period.params.de ?? ""} id="f-de" name="de" type="date" defaultValue={period.params.de ?? ""} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="f-ate">Até</Label>
            <Input key={period.params.ate ?? ""} id="f-ate" name="ate" type="date" defaultValue={period.params.ate ?? ""} />
          </div>
          <Button type="submit" variant="outline">
            Ver datas
          </Button>
        </form>
      </div>
    </section>
  );
}

export function SearchBar({ basePath, q, keep = {}, label = "Buscar" }: { basePath: string; q?: string; keep?: Params; label?: string }) {
  return (
    <form action={basePath} method="get" role="search" className="mb-4 flex flex-wrap items-end gap-2">
      <Hidden values={keep} />
      <div className="flex min-w-0 flex-1 flex-col gap-2 sm:max-w-sm">
        <Label htmlFor="q">{label}</Label>
        <Input key={q ?? ""} id="q" name="q" type="search" defaultValue={q ?? ""} maxLength={100} />
      </div>
      <Button type="submit" variant="outline">
        Filtrar
      </Button>
      {q ? (
        <Button asChild variant="ghost">
          <Link href={listHref(basePath, keep)}>Limpar busca</Link>
        </Button>
      ) : null}
    </form>
  );
}

export function ViewToggle({ basePath, view, keep = {} }: { basePath: string; view: ListParams["view"]; keep?: Params }) {
  const grid = view === "grade";
  return (
    <div role="group" aria-label="Forma de exibir" className="flex flex-wrap gap-2">
      <Button asChild size="sm" variant={grid ? "outline" : "secondary"}>
        <Link href={listHref(basePath, { ...keep, view: undefined })} aria-current={grid ? undefined : "true"}>
          <List aria-hidden="true" /> Lista
        </Link>
      </Button>
      <Button asChild size="sm" variant={grid ? "secondary" : "outline"}>
        <Link href={listHref(basePath, { ...keep, view: "grade" })} aria-current={grid ? "true" : undefined}>
          <LayoutGrid aria-hidden="true" /> Grade
        </Link>
      </Button>
    </div>
  );
}

/** Conjunto completo das listas: busca, periodo (se a tela tiver data) e exibicao. */
export function ListToolbar({ basePath, list, clientId, today, views = true, searchLabel }: { basePath: string; list: ListParams; clientId?: string; today?: string; views?: boolean; searchLabel?: string }) {
  const view = list.view === "grade" ? "grade" : undefined;
  return (
    <>
      <SearchBar basePath={basePath} q={list.q} label={searchLabel} keep={keptParams(list, clientId)} />
      {today ? <PeriodFilter basePath={basePath} period={list.period} today={today} keep={{ client: clientId, q: list.q, view }} /> : null}
      {views ? (
        <div className="mb-4">
          <ViewToggle basePath={basePath} view={list.view} keep={{ client: clientId, q: list.q, ...list.period.params }} />
        </div>
      ) : null}
    </>
  );
}
