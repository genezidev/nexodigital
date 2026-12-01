import type { ReactNode } from "react";
import { AppShell, type NavItem } from "@/components/app/shell";
import { loadInitialNotifications } from "@/server/page-notifications";
import { ROLE_LABEL } from "@/lib/schemas";
import { getMyClients, requireClientPageActor } from "@/server/page-session";

const NAV: NavItem[] = [
  { href: "/portal", label: "Início", icon: "home", exact: true },
  { href: "/portal/plan", label: "Meu plano", icon: "plan" },
  { href: "/portal/calendar", label: "Calendário", icon: "calendar" },
  { href: "/portal/contents", label: "Conteúdos", icon: "contents" },
  { href: "/portal/approvals", label: "Aprovações", icon: "approvals" },
  { href: "/portal/scripts", label: "Roteiros", icon: "scripts" },
  { href: "/portal/metrics", label: "Indicadores", icon: "metrics" },
  { href: "/portal/improvements", label: "Melhorias", icon: "improvements" },
  { href: "/portal/meetings", label: "Reuniões", icon: "meetings" },
  { href: "/portal/links", label: "Central de links", icon: "links" },
  { href: "/portal/reports", label: "Relatórios", icon: "reports" },
  { href: "/portal/profile", label: "Perfil", icon: "profile" },
];

// D-0026: "Equipe" so aparece para o dono do cliente ativo. E conveniencia: a pagina e a API conferem de novo no servidor.
// D-0029: "Financeiro" tambem so para o dono (colaborador nunca ve dinheiro nem contratos).
const NAV_OWNER: NavItem[] = [...NAV.slice(0, -1), { href: "/portal/finance", label: "Financeiro", icon: "finance" }, { href: "/portal/contracts", label: "Contratos", icon: "contracts" }, { href: "/portal/team", label: "Equipe", icon: "team" }, NAV[NAV.length - 1]];

// Portal do cliente. A lista de clientes do seletor vem do banco (participacoes ativas da pessoa logada);
// o "cliente ativo" mostrado so conta se ainda estiver nessa lista. Cada pagina repete a decisao de acesso.
export default async function PortalLayout({ children }: { children: ReactNode }) {
  const actor = await requireClientPageActor();
  const clients = await getMyClients(actor.userId);
  const active = clients.find((c) => c.id === actor.activeClientId) ?? null;
  return (
    <AppShell
      area="portal"
      user={{ name: actor.name, email: actor.email, roleLabel: active ? ROLE_LABEL[active.role] : "Cliente" }}
      themePreference={actor.themePreference}
      nav={active?.role === "CLIENT_OWNER" ? NAV_OWNER : NAV}
      contextLabel={active?.name ?? "Portal do cliente"}
      profileHref="/portal/profile"
      notifications={await loadInitialNotifications(actor.userId)}
      switcher={{ activeClientId: active?.id ?? null, clients: clients.map((c) => ({ id: c.id, name: c.name })) }}
    >
      {children}
    </AppShell>
  );
}
