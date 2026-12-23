import { Lock } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { BrandLogo } from "@/components/app/brand";
import { PublicThemeToggle } from "@/components/app/public-theme-toggle";

/** Ondas decorativas do painel de marca (so enfeite: escondidas dos leitores de tela). */
function Waves({ id, className }: { id: string; className?: string }) {
  return (
    <svg viewBox="0 0 600 220" preserveAspectRatio="none" aria-hidden="true" className={className}>
      <defs>
        <linearGradient id={`${id}-a`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#0750db" stopOpacity="0" />
          <stop offset="0.6" stopColor="#2f7bff" stopOpacity="0.9" />
          <stop offset="1" stopColor="#6aa6ff" />
        </linearGradient>
        <filter id={`${id}-glow`} x="-10%" y="-40%" width="120%" height="180%">
          <feGaussianBlur stdDeviation="6" />
        </filter>
      </defs>
      <path d="M0 190 C 120 150, 200 200, 320 150 S 520 40, 600 30" fill="none" stroke={`url(#${id}-a)`} strokeWidth="6" filter={`url(#${id}-glow)`} />
      <path d="M0 190 C 120 150, 200 200, 320 150 S 520 40, 600 30" fill="none" stroke={`url(#${id}-a)`} strokeWidth="2.5" />
      <path d="M0 215 C 140 175, 240 215, 360 170 S 540 80, 600 70 L600 220 L0 220 Z" fill="#0750db" fillOpacity="0.14" />
    </svg>
  );
}

/**
 * Moldura das telas publicas (login, convite, recuperacao). Sem menu: quem nao entrou nao ve navegacao.
 * Desktop: painel de marca a esquerda e formulario a direita. Celular: so o formulario, com as ondas ao fundo.
 */
export function AuthCard({
  title,
  description,
  children,
  invitationOnly = false,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  /** Mostra o aviso "Acesso exclusivo por convite" (tela de login). */
  invitationOnly?: boolean;
}) {
  return (
    <main id="conteudo" className="grid min-h-dvh lg:grid-cols-2">
      <aside className="relative hidden overflow-hidden bg-[#0b1220] text-white lg:flex lg:flex-col lg:justify-center lg:px-16">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_20%_20%,#0a2f8f_0%,#0b1220_62%)]" aria-hidden="true" />
        <div className="relative z-10 max-w-md">
          <p className="text-5xl leading-[1.1] font-bold tracking-tight">
            Sua evolução, <br />
            em <span className="text-[#3d8bff]">um só lugar.</span>
          </p>
          <div className="mt-6 h-1 w-12 rounded-full bg-[#3d8bff]" aria-hidden="true" />
          <p className="mt-6 text-lg text-white/80">Acompanhe estratégias, conteúdos, entregas e resultados.</p>
        </div>
        <Waves id="wave-desk" className="absolute inset-x-0 bottom-0 h-56 w-full" />
      </aside>

      <section className="relative flex flex-col items-center justify-center overflow-hidden px-6 py-16">
        <div className="relative z-10 flex w-full max-w-sm flex-col gap-6">
          <div className="flex flex-col items-center gap-5 text-center">
            <BrandLogo />
            <div className="flex flex-col gap-1.5">
              <h1 className="text-2xl font-bold">{title}</h1>
              {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
            </div>
          </div>
          <div className="flex flex-col gap-5">{children}</div>
          {invitationOnly ? (
            <p className="flex items-center justify-center gap-2 border-t pt-4 text-sm text-muted-foreground">
              <Lock className="size-4" aria-hidden="true" /> Acesso exclusivo por convite
            </p>
          ) : null}
          <p className="text-center text-sm">
            <Link className="text-muted-foreground underline underline-offset-4" href="/privacidade">
              Privacidade dos seus dados
            </Link>
          </p>
        </div>
        {/* Depois do formulario no DOM: o primeiro Tab vai para o campo de e-mail; visualmente fica no canto. */}
        <PublicThemeToggle className="absolute top-4 right-4" />
        <Waves id="wave-mob" className="pointer-events-none absolute inset-x-0 bottom-0 h-32 w-full opacity-40 lg:hidden" />
      </section>
    </main>
  );
}
