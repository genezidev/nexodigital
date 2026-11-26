import Image from "next/image";
import { cn } from "@/lib/utils";

/** Logotipo completo. O tema muda por CSS (sem script): uma imagem para fundo claro e outra para fundo escuro. */
export function BrandLogo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex", className)}>
      <Image src="/brand/logo-claro.png" alt="Nexo Digital" width={720} height={113} priority className="h-10 w-auto dark:hidden" />
      <Image src="/brand/logo-escuro.png" alt="Nexo Digital" width={720} height={113} priority className="hidden h-10 w-auto dark:block" />
    </span>
  );
}

/** So o simbolo "N" (menu lateral). */
export function BrandMark({ className }: { className?: string }) {
  return <Image src="/brand/icone.png" alt="" width={192} height={192} aria-hidden="true" className={cn("size-8", className)} />;
}
