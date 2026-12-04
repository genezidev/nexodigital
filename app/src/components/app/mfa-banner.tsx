import { ShieldAlert } from "lucide-react";
import Link from "next/link";

/** Aviso para o ADMIN que ainda nao ativou o segundo fator (spec 0009). Nao bloqueia nada. */
export function MfaBanner() {
  return (
    <p className="flex items-center gap-2 border-b bg-muted px-3 py-2 text-sm text-foreground md:px-8">
      <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
      <span>
        Sua conta de administrador está protegida só pela senha.{" "}
        <Link href="/admin/settings" className="inline-block py-1 font-semibold underline underline-offset-4">
          Ativar o segundo fator
        </Link>
      </span>
    </p>
  );
}
