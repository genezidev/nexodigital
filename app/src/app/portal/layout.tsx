import type { ReactNode } from "react";
import { AppShell, type NavEntry } from "@/components/app/shell";
import { PushSync } from "@/components/app/push-toggle";
import { SupportBanner } from "@/components/app/support-actions";
import { loadInitialNotifications } from "@/server/page-notifications";
import { ROLE_LABEL } from "@/lib/schemas";
import { getMyClients, requireClientPageActor } from "@/server/page-session";

// Menu em grupos (fase 4.5, lote B). D-0026: "Equipe" so para o dono do cliente ativo. D-0029: "Financeiro" e "Contratos" tambem so
// para o dono (colaborador nunca ve dinheiro nem contratos). E conveniencia: cada pagina e API confere de novo no servidor.
function portalNav(isOwner: boolean): NavEntry[] {
  return [
    { href: "/portal", label: "Início", icon: "home", exact: true },
    { href: "/portal/approvals", label: "Aprovações", icon: "approvals" },
    {
      label: "Conteúdo",
      icon: "contents",
      items: [
        { href: "/portal/calendar", label: "Calendário", icon: "calendar" },
        { href: "/portal/contents", label: "Conteúdos", icon: "contents" },
        { href: "/portal/scripts", label: "Roteiros", icon: "scripts" },
        { href: "/portal/posts", label: "Meus posts", icon: "posts" },
      ],
    },
    {
      label: "Resultados",
      icon: "metrics",
      items: [
        { href: "/portal/metrics", label: "Indicadores", icon: "metrics" },
        { href: "/portal/reports", label: "Relatórios", icon: "reports" },
        { href: "/portal/links", label: "Central de links", icon: "links" },
        { href: "/portal/improvements", label: "Melhorias", icon: "improvements" },
      ],
    },
    { href: "/portal/meetings", label: "Reuniões", icon: "meetings" },
    {
      label: "Minha conta",
      icon: "plan",
      items: [
        { href: "/portal/plan", label: "Meu plano", icon: "plan" },
        ...(isOwner
          ? ([
              { href: "/portal/finance", label: "Financeiro", icon: "finance" },
              { href: "/portal/contracts", label: "Contratos", icon: "contracts" },
              { href: "/portal/team", label: "Equipe", icon: "team" },
            ] as const)
          : []),
      ],
    },
    { href: "/portal/profile", label: "Perfil", icon: "profile" },
  ];
}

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
      nav={portalNav(active?.role === "CLIENT_OWNER")}
      contextLabel={active?.name ?? "Portal do cliente"}
      banner={actor.support ? <SupportBanner personName={actor.name} expiresAt={actor.support.expiresAt.toISOString()} /> : null}
      profileHref="/portal/profile"
      notifications={await loadInitialNotifications(actor.userId)}
      switcher={{ activeClientId: active?.id ?? null, clients: clients.map((c) => ({ id: c.id, name: c.name })) }}
    >
      {actor.support ? null : <PushSync userId={actor.userId} />}
      {children}
    </AppShell>
  );
}
