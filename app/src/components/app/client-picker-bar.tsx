"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Escolha do cliente nas telas de agencia: campo de busca por nome com lista. Ao escolher, a tela do cliente abre na hora (sem botao
 * "Abrir"). O cliente escolhido vai na URL so como ALVO e fica lembrado num cookie de preferencia, para nao sumir ao trocar de aba ou
 * recarregar; o servidor SEMPRE confere se esta pessoa pode ver aquele cliente (404 uniforme se nao puder, e o cookie so vale se ainda valer).
 */

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
export const CLIENT_COOKIE = "nexo_client";

export function rememberClient(id: string) {
  try {
    document.cookie = `${CLIENT_COOKIE}=${encodeURIComponent(id)}; path=/; max-age=31536000; SameSite=Lax`;
  } catch {
    // sem cookie a escolha continua valendo pela URL
  }
}

export function ClientScopeBar({ action, clients, selectedId }: { action: string; clients: { id: string; name: string }[]; selectedId?: string }) {
  const router = useRouter();
  const uid = useId();
  const listId = `${uid}-lista`;
  const selected = clients.find((c) => c.id === selectedId) ?? null;
  const [text, setText] = useState(selected?.name ?? "");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);

  // Chegar por um link com ?client= tambem vira o cliente lembrado (some ao trocar de aba so se a pessoa escolher outro).
  useEffect(() => {
    if (selectedId) rememberClient(selectedId);
  }, [selectedId]);

  const matches = useMemo(() => {
    const q = norm(text.trim());
    // Com o nome do cliente escolhido no campo, mostra a lista toda para poder trocar.
    if (!q || (selected && norm(selected.name) === q)) return clients;
    return clients.filter((c) => norm(c.name).includes(q));
  }, [text, clients, selected]);

  function choose(c: { id: string; name: string }) {
    setText(c.name);
    setOpen(false);
    rememberClient(c.id);
    if (c.id !== selectedId) router.push(`${action}?client=${encodeURIComponent(c.id)}`);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(i + 1, Math.max(matches.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const c = matches[active];
      if (open && c) choose(c);
    } else if (e.key === "Escape") {
      setOpen(false);
      setText(selected?.name ?? "");
    }
  }

  return (
    <div className="mb-4 flex max-w-sm flex-col gap-2" ref={boxRef} role="search" aria-label="Escolher cliente">
      <Label htmlFor={`${uid}-campo`}>Cliente</Label>
      <div className="relative">
        <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          id={`${uid}-campo`}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && matches[active] ? `${uid}-op-${matches[active].id}` : undefined}
          autoComplete="off"
          className="pl-9"
          placeholder="Digite o nome ou escolha um cliente"
          value={text}
          onFocus={(e) => {
            setOpen(true);
            e.currentTarget.select();
          }}
          onBlur={(e) => {
            // Fecha ao sair do campo, a menos que o foco va para um item da lista (o clique cuida disso).
            if (!boxRef.current?.contains(e.relatedTarget as Node | null)) {
              setOpen(false);
              setText(selected?.name ?? "");
            }
          }}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />
        {open ? (
          <ul id={listId} role="listbox" aria-label="Clientes" className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md">
            {matches.length === 0 ? (
              <li className="px-3 py-2 text-sm text-muted-foreground" role="presentation">Nenhum cliente com esse nome.</li>
            ) : (
              matches.map((c, i) => (
                <li
                  key={c.id}
                  id={`${uid}-op-${c.id}`}
                  role="option"
                  aria-selected={c.id === selectedId}
                  tabIndex={-1}
                  className={`cursor-pointer rounded-sm px-3 py-2 text-sm ${i === active ? "bg-accent text-accent-foreground" : ""} ${c.id === selectedId ? "font-semibold" : ""}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(c)}
                >
                  {c.name}
                </li>
              ))
            )}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
