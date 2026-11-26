"use client";

import { Bell, CheckCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ApiError, api, type NotificationsPayload } from "@/lib/api/client";
import { formatDateTime } from "@/lib/formatting/date";
import { cn } from "@/lib/utils";

const POLL_MS = 60_000;

/** Destino so se for caminho interno do proprio sistema (o servidor ja grava assim; aqui e a segunda conferencia). */
function safeHref(href: string): string | null {
  return href.startsWith("/") && !href.startsWith("//") ? href : null;
}

/**
 * Sino de avisos. O inicial vem do servidor (sem "pisca"); depois consulta a cada minuto e ao voltar para a aba.
 * Ler um aviso o marca como lido e abre o item. Nada aqui decide quem recebe: isso e do banco.
 */
export function NotificationBell({ initial }: { initial: NotificationsPayload | null }) {
  const router = useRouter();
  const [data, setData] = useState<NotificationsPayload>(initial ?? { unread: 0, items: [] });
  const [open, setOpen] = useState(false);
  const busy = useRef(false);

  const refresh = useCallback(async () => {
    if (busy.current || document.visibilityState === "hidden") return;
    busy.current = true;
    try {
      setData(await api.notifications());
    } catch {
      // Falha de rede ao consultar nao incomoda a pessoa: tenta de novo no proximo ciclo.
    } finally {
      busy.current = false;
    }
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => void refresh(), POLL_MS);
    const onVisible = () => void refresh();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [refresh]);

  async function openItem(id: string, href: string, wasUnread: boolean) {
    const target = safeHref(href);
    if (wasUnread) {
      setData((d) => ({ unread: Math.max(d.unread - 1, 0), items: d.items.map((n) => (n.id === id ? { ...n, readAt: new Date().toISOString() } : n)) }));
      try {
        await api.markNotificationRead(id);
      } catch (error) {
        toast.error(error instanceof ApiError ? error.message : "Não foi possível marcar como lida.");
      }
    }
    if (target) router.push(target);
  }

  async function readAll() {
    try {
      await api.markAllNotificationsRead();
      setData((d) => ({ unread: 0, items: d.items.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })) }));
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Não foi possível marcar como lidas.");
    }
  }

  // O nome acessivel precisa conter o MESMO texto que aparece na bolinha ("99+" quando passa de 99): WCAG 2.5.3.
  const badge = data.unread > 99 ? "99+" : String(data.unread);
  const label = data.unread > 0 ? `Notificações, ${badge} não lida${data.unread === 1 ? "" : "s"}` : "Notificações, nenhuma nova";
  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) void refresh();
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={label}>
          <Bell aria-hidden="true" />
          {data.unread > 0 ? (
            <span
              aria-hidden="true"
              className="absolute top-1 right-1 flex min-w-5 items-center justify-center rounded-full bg-[#0750db] px-1 text-[0.7rem] leading-5 font-bold text-white"
            >
              {badge}
            </span>
          ) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[min(22rem,calc(100vw-1.5rem))] p-0">
        <DropdownMenuLabel className="flex items-center justify-between gap-2 px-3 py-2">
          <span className="text-sm font-semibold">Notificações</span>
          <Button variant="ghost" size="sm" disabled={data.unread === 0} onClick={() => void readAll()} className="h-8 gap-1 px-2 text-xs">
            <CheckCheck aria-hidden="true" /> Marcar todas como lidas
          </Button>
        </DropdownMenuLabel>
        <DropdownMenuSeparator className="my-0" />
        {data.items.length === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-muted-foreground">Você não tem notificações.</p>
        ) : (
          <ul className="max-h-[min(28rem,70dvh)] overflow-y-auto">
            {data.items.map((n) => {
              const unread = n.readAt === null;
              return (
                <li key={n.id}>
                  <DropdownMenuItem onSelect={() => void openItem(n.id, n.href, unread)} className="flex min-h-14 cursor-pointer items-start gap-3 rounded-none px-3 py-2.5">
                    <span aria-hidden="true" className={cn("mt-1.5 size-2 shrink-0 rounded-full", unread ? "bg-[#0750db]" : "bg-transparent")} />
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className={cn("text-sm", unread ? "font-semibold" : "font-medium text-muted-foreground")}>
                        {unread ? <span className="sr-only">Não lida: </span> : null}
                        {n.title}
                      </span>
                      {n.detail ? <span className="truncate text-sm text-muted-foreground">{n.detail}</span> : null}
                      <span className="text-xs text-muted-foreground">
                        {n.clientName} · {formatDateTime(n.createdAt)}
                      </span>
                    </span>
                  </DropdownMenuItem>
                </li>
              );
            })}
          </ul>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
