"use client";

import { Sparkles, Link2, BarChart3, Images, BellRing,
  BadgeCheck,
  Building2,
  CalendarClock,
  CalendarDays,
  Clapperboard,
  ChevronDown,
  ClipboardCheck,
  FileText,
  FileBarChart,
  FileSignature,
  Package,
  Repeat,
  Home,
  LayoutDashboard,
  Lightbulb,
  LogOut,
  Menu,
  ScrollText,
  UserRound,
  Settings,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode, useEffect, useId } from "react";
import { toast } from "sonner";
import { BrandMark } from "@/components/app/brand";
import { NotificationBell } from "@/components/app/notification-bell";
import { disablePush } from "@/lib/push-client";
import { ThemeSync, ThemeToggle, type ThemeChoice } from "@/components/app/theme";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { ApiError, api, type NotificationsPayload } from "@/lib/api/client";
import { hardNavigate } from "@/lib/navigation";
import { cn } from "@/lib/utils";

const ICONS = {
  dashboard: LayoutDashboard,
  clients: Building2,
  audit: ScrollText,
  profile: UserRound,
  home: Home,
  plans: Package,
  subscriptions: Repeat,
  calendar: CalendarDays,
  contents: FileText,
  scripts: Clapperboard,
  approvals: ClipboardCheck,
  plan: BadgeCheck,
  team: Users,
  finance: Wallet,
  contracts: FileSignature,
  reports: FileBarChart,
  metrics: BarChart3,
  links: Link2,
  improvements: Sparkles,
  meetings: CalendarClock,
  reminders: BellRing,
  posts: Images,
  ideas: Lightbulb,
  settings: Settings,
} satisfies Record<string, LucideIcon>;

export interface NavItem {
  href: string;
  label: string;
  icon: keyof typeof ICONS;
  /** Quando true, so fica ativo na rota exata (ex.: /admin nao e ativo em /admin/clients). */
  exact?: boolean;
}

/** Grupo que abre e fecha com os submenus dentro. Grupo com um item so aparece como item comum; vazio nao aparece. */
export interface NavGroup {
  label: string;
  icon: keyof typeof ICONS;
  items: NavItem[];
}

export type NavEntry = NavItem | NavGroup;
const isGroup = (e: NavEntry): e is NavGroup => "items" in e;

export interface ShellProps {
  /** Faixa acima do topo (modo suporte). */
  banner?: ReactNode;
  area: "admin" | "portal";
  user: { name: string; email: string; roleLabel: string };
  themePreference: ThemeChoice;
  nav: NavEntry[];
  contextLabel: string;
  profileHref: string;
  /** Portal: clientes que a pessoa pode escolher. O servidor reconfere a escolha. */
  switcher?: { activeClientId: string | null; clients: { id: string; name: string }[] };
  /** Avisos iniciais do sino (carregados no servidor); null se nao foi possivel carregar. */
  notifications?: NotificationsPayload | null;
  children: ReactNode;
}

function Brand() {
  return (
    <div className="flex items-center gap-2 px-2 text-sidebar-foreground">
      <BrandMark />
      <span className="text-lg font-semibold tracking-tight">Nexo Digital</span>
    </div>
  );
}

const isActiveItem = (pathname: string, item: NavItem) => (item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`));

const rowClass = (active: boolean) =>
  cn(
    "flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors",
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sidebar-primary",
    active ? "bg-sidebar-accent text-sidebar-foreground" : "text-sidebar-muted hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
  );

function NavLink({ item, nested, onNavigate }: { item: NavItem; nested?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const Icon = ICONS[item.icon];
  const active = isActiveItem(pathname, item);
  return (
    <Link href={item.href} aria-current={active ? "page" : undefined} onClick={onNavigate} className={cn(rowClass(active), nested && "pl-10")}>
      <Icon className={cn(nested ? "size-4" : "size-5", active && "text-sidebar-primary")} aria-hidden="true" />
      {item.label}
    </Link>
  );
}

const NAV_STORE = "nexo.menu";
const readOpenGroups = (): Record<string, boolean> => {
  try {
    return JSON.parse(window.localStorage.getItem(NAV_STORE) ?? "{}") as Record<string, boolean>;
  } catch {
    return {};
  }
};

function NavGroupEntry({ group, onNavigate }: { group: NavGroup; onNavigate?: () => void }) {
  const pathname = usePathname();
  const panelId = useId();
  const Icon = ICONS[group.icon];
  const containsActive = group.items.some((i) => isActiveItem(pathname, i));
  // `null` = a pessoa ainda nao mexeu: o grupo da tela atual fica aberto. A escolha dela e lembrada neste navegador.
  const [chosen, setChosen] = useState<boolean | null>(null);
  useEffect(() => {
    const saved = readOpenGroups()[group.label];
    // eslint-disable-next-line react-hooks/set-state-in-effect -- le a preferencia do navegador so depois de montar (no servidor ela nao existe)
    if (typeof saved === "boolean") setChosen(saved);
  }, [group.label]);
  // Entrar numa tela de um grupo fechado reabre o grupo, para a pessoa ver onde esta.
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    if (containsActive) setChosen(true);
  }
  const open = chosen ?? containsActive;
  function toggle() {
    setChosen(!open);
    try {
      window.localStorage.setItem(NAV_STORE, JSON.stringify({ ...readOpenGroups(), [group.label]: !open }));
    } catch {
      // sem armazenamento o menu continua funcionando, so nao lembra
    }
  }
  return (
    <>
      <button type="button" aria-expanded={open} aria-controls={panelId} onClick={toggle} className={cn(rowClass(false), containsActive && "text-sidebar-foreground")}>
        <Icon className={cn("size-5", containsActive && "text-sidebar-primary")} aria-hidden="true" />
        <span className="flex-1 text-left">{group.label}</span>
        <ChevronDown aria-hidden="true" className={cn("size-4 transition-transform", open && "rotate-180")} />
      </button>
      <ul id={panelId} hidden={!open} className="mt-1 flex flex-col gap-1">
        {group.items.map((item) => (
          <li key={item.href}>
            <NavLink item={item} nested onNavigate={onNavigate} />
          </li>
        ))}
      </ul>
    </>
  );
}

function NavLinks({ items, onNavigate }: { items: NavEntry[]; onNavigate?: () => void }) {
  // Grupo vazio some; grupo com um item so vira item comum (ex.: "Minha conta" do colaborador, so com "Meu plano").
  const entries = items.flatMap((e): NavEntry[] => (!isGroup(e) ? [e] : e.items.length === 0 ? [] : e.items.length === 1 ? [e.items[0]] : [e]));
  return (
    <ul className="flex flex-col gap-1">
      {entries.map((entry) => (
        <li key={isGroup(entry) ? entry.label : entry.href}>
          {isGroup(entry) ? <NavGroupEntry group={entry} onNavigate={onNavigate} /> : <NavLink item={entry} onNavigate={onNavigate} />}
        </li>
      ))}
    </ul>
  );
}

function UserMenu({ user, profileHref }: Pick<ShellProps, "user" | "profileHref">) {
  const [busy, setBusy] = useState(false);
  async function logout() {
    setBusy(true);
    try {
      // Quem sai deixa de receber notificacoes neste aparelho (o banco tambem desliga junto com a sessao).
      await disablePush().catch(() => undefined);
      await api.logout();
      // Recarga completa: descarta todo estado e cache de rota em memoria da sessao que acabou.
      hardNavigate("/login");
    } catch (error) {
      setBusy(false);
      toast.error(error instanceof ApiError ? error.message : "Não foi possível sair. Tente novamente.");
    }
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="max-w-[12rem] gap-2 px-2" aria-label={`Menu da conta de ${user.name}`}>
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground" aria-hidden="true">
            <UserRound className="size-4" />
          </span>
          <span className="hidden truncate text-sm font-medium sm:inline">{user.name}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="flex flex-col gap-0.5">
          <span className="truncate text-sm font-semibold">{user.name}</span>
          <span className="truncate text-xs font-normal text-muted-foreground">{user.email}</span>
          <span className="text-xs font-normal text-muted-foreground">{user.roleLabel}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href={profileHref}>
            <UserRound aria-hidden="true" /> Perfil
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={busy}
          onSelect={(event) => {
            event.preventDefault();
            void logout();
          }}
        >
          <LogOut aria-hidden="true" /> Sair
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ClientSwitcher({ switcher }: { switcher: NonNullable<ShellProps["switcher"]> }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  if (switcher.clients.length === 0) return <span className="truncate text-sm text-muted-foreground">Sem cliente ativo</span>;
  if (switcher.clients.length === 1) return <span className="truncate text-sm font-semibold">{switcher.clients[0].name}</span>;
  async function change(clientId: string) {
    setBusy(true);
    try {
      await api.switchClient(clientId);
      toast.success("Cliente alterado.");
      // Remonta a tela do cliente anterior e busca tudo de novo no servidor, que reconfere a participacao.
      router.refresh();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Não foi possível trocar de cliente.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Select value={switcher.activeClientId ?? undefined} onValueChange={(v) => void change(v)} disabled={busy}>
      <SelectTrigger aria-label="Cliente ativo" className="w-full max-w-[16rem] min-w-0">
        <SelectValue placeholder="Escolha um cliente" />
      </SelectTrigger>
      <SelectContent>
        {switcher.clients.map((c) => (
          <SelectItem key={c.id} value={c.id}>
            {c.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function AppShell({ area, user, themePreference, nav, contextLabel, profileHref, switcher, notifications, banner, children }: ShellProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  return (
    <div className="min-h-dvh">
      <ThemeSync preference={themePreference} />
      <a
        href="#conteudo"
        className="sr-only z-[60] rounded-md bg-primary px-4 py-3 text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Ir para o conteúdo
      </a>

      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col gap-6 border-r border-sidebar-border bg-sidebar p-4 md:flex" aria-label="Navegação principal">
        <Brand />
        {/* A lista rola sozinha quando nao cabe na altura da tela (antes os ultimos itens ficavam cortados). */}
        <nav aria-label={area === "admin" ? "Administração" : "Portal"} className="-mr-2 min-h-0 flex-1 overflow-y-auto pr-2">
          <NavLinks items={nav} />
        </nav>
      </aside>

      <div className="md:pl-60">
        <div className="sticky top-0 z-20">
        {banner}
        <header className="flex h-16 items-center gap-2 border-b bg-background px-3 md:px-8">
          <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="md:hidden" aria-label="Abrir menu de navegação">
                <Menu aria-hidden="true" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-72 gap-6 border-sidebar-border bg-sidebar p-4 text-sidebar-foreground [&>button]:text-sidebar-foreground">
              <SheetTitle className="sr-only">Menu de navegação</SheetTitle>
              <SheetDescription className="sr-only">Escolha uma página do sistema.</SheetDescription>
              <Brand />
              <nav aria-label={area === "admin" ? "Administração" : "Portal"} className="min-h-0 flex-1 overflow-y-auto">
                <NavLinks items={nav} onNavigate={() => setDrawerOpen(false)} />
              </nav>
            </SheetContent>
          </Sheet>

          <div className="flex min-w-0 flex-1 items-center gap-2">
            {switcher ? (
              <ClientSwitcher switcher={switcher} />
            ) : (
              <span className="truncate text-sm font-semibold">{contextLabel}</span>
            )}
          </div>

          <NotificationBell initial={notifications ?? null} />
          <ThemeToggle preference={themePreference} />
          <UserMenu user={user} profileHref={profileHref} />
        </header>
        </div>

        <main id="conteudo" tabIndex={-1} className="mx-auto w-full max-w-6xl px-4 py-6 outline-none md:px-8 md:py-8">
          {/* A chave remonta o conteudo ao trocar de cliente: nenhum estado do cliente anterior sobrevive. */}
          <div key={switcher?.activeClientId ?? "sem-cliente"}>{children}</div>
        </main>
      </div>
    </div>
  );
}
