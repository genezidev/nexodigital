import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { AppShell, type NavEntry, type NavItem } from "@/components/app/shell";
import { loadInitialNotifications } from "@/server/page-notifications";
import { AccessDenied } from "@/components/app/states";
import { MfaBanner } from "@/components/app/mfa-banner";
import { ROLE_LABEL } from "@/lib/schemas";
import { getPageActor } from "@/server/page-session";

// Area da agencia (ADMIN e STAFF). O layout monta o menu, mas a decisao de acesso e REPETIDA em cada
// pagina e handler: este layout nunca e a unica barreira.
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const actor = await getPageActor();
  if (!actor) redirect("/login");
  if (actor.role === "USER") {
    return (
      <main id="conteudo" className="mx-auto flex min-h-dvh max-w-xl items-center px-4 py-10">
        <div className="w-full">
          <AccessDenied homeHref="/portal" />
        </div>
      </main>
    );
  }
  const isAdmin = actor.role === "ADMIN";
  const adminOnly = (items: NavItem[]): NavItem[] => (isAdmin ? items : []);
  // Menu em grupos (fase 4.5, lote B). Grupo vazio some sozinho (ex.: Financeiro e Sistema para a equipe).
  const nav: NavEntry[] = [
    { href: "/admin", label: "Painel", icon: "dashboard", exact: true },
    {
      label: "Clientes e planos",
      icon: "clients",
      items: [
        { href: "/admin/clients", label: "Clientes", icon: "clients" },
        { href: "/admin/plans", label: "Planos", icon: "plans" },
        { href: "/admin/subscriptions", label: "Assinaturas e ciclos", icon: "subscriptions" },
      ],
    },
    {
      label: "Produção",
      icon: "contents",
      items: [
        { href: "/admin/calendar", label: "Calendário", icon: "calendar" },
        { href: "/admin/contents", label: "Conteúdos", icon: "contents" },
        { href: "/admin/scripts", label: "Roteiros", icon: "scripts" },
        { href: "/admin/posts", label: "Meus posts", icon: "posts" },
        { href: "/admin/ideas", label: "Banco de ideias", icon: "ideas" },
      ],
    },
    {
      label: "Resultados",
      icon: "metrics",
      items: [
        { href: "/admin/metrics", label: "Indicadores", icon: "metrics" },
        { href: "/admin/reports", label: "Relatórios", icon: "reports" },
        { href: "/admin/improvements", label: "Melhorias", icon: "improvements" },
      ],
    },
    { href: "/admin/meetings", label: "Reuniões", icon: "meetings" },
    { href: "/admin/reminders", label: "Lembretes", icon: "reminders" },
    {
      label: "Financeiro",
      icon: "finance",
      items: adminOnly([
        { href: "/admin/finance", label: "Cobranças", icon: "finance" },
        { href: "/admin/contracts", label: "Contratos", icon: "contracts" },
      ]),
    },
    {
      label: "Sistema",
      icon: "settings",
      items: adminOnly([
        { href: "/admin/audit", label: "Auditoria", icon: "audit" },
        { href: "/admin/settings", label: "Configurações", icon: "settings" },
      ]),
    },
    { href: "/admin/profile", label: "Perfil", icon: "profile" },
  ];
  return (
    <AppShell
      area="admin"
      user={{ name: actor.name, email: actor.email, roleLabel: ROLE_LABEL[actor.role] }}
      themePreference={actor.themePreference}
      nav={nav}
      contextLabel={actor.role === "ADMIN" ? "Painel da agência" : "Equipe da agência"}
      profileHref="/admin/profile"
      notifications={await loadInitialNotifications(actor.userId)}
      banner={isAdmin && !actor.twoFactorEnabled ? <MfaBanner /> : null}
    >
      {children}
    </AppShell>
  );
}
