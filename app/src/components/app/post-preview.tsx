"use client";

import { Eye, EyeOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { embedHeight } from "@/lib/instagram";

// Previa de um post (spec 0007). Nada do Instagram carrega antes do toque. O quadro e de outra origem: o navegador
// impede que ele leia o Nexo; `allow-same-origin` vale so para a origem DELE, e a navegacao da pagina fica bloqueada.
// No celular o quadro vai ate as bordas do cartao: abaixo de 326 px o Instagram corta a imagem.

export function PostPreview({ src, title }: { src: string; title: string }) {
  const [open, setOpen] = useState(false);
  const [height, setHeight] = useState(640);
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    if (!open) return;
    function onMessage(e: MessageEvent) {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const h = embedHeight(e.origin, e.data);
      if (h) setHeight(h);
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [open]);
  return (
    <div className="flex flex-col gap-3">
      <div>
        <Button variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />} {open ? "Ocultar prévia" : "Ver prévia"}
          <span className="sr-only"> de {title}</span>
        </Button>
      </div>
      {open ? (
        <>
          <iframe
            ref={frame}
            src={src}
            title={`Prévia no Instagram: ${title}`}
            sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
            referrerPolicy="strict-origin-when-cross-origin"
            className="-mx-6 w-[calc(100%+3rem)] max-w-[540px] border-y bg-white sm:mx-0 sm:w-full sm:rounded-lg sm:border-x"
            style={{ height }}
          />
          <p className="text-xs text-muted-foreground">A prévia vem direto do Instagram. Se não aparecer, use o link da publicação.</p>
        </>
      ) : null}
    </div>
  );
}
