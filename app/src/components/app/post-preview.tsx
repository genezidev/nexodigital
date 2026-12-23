"use client";

import { Eye } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { embedHeight } from "@/lib/instagram";

// Previa de um post em janela (spec 0012; regras de seguranca da spec 0007). Nada do Instagram carrega antes do toque. O quadro
// e de outra origem: o navegador impede que ele leia o Nexo; `allow-same-origin` vale so para a origem DELE, e a navegacao da
// pagina fica bloqueada. No celular o quadro vai ate as bordas da janela: abaixo de 326 px o Instagram corta a imagem.

function Frame({ src, title }: { src: string; title: string }) {
  const [height, setHeight] = useState(640);
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    function onMessage(e: MessageEvent) {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const h = embedHeight(e.origin, e.data);
      if (h) setHeight(h);
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  return (
    <iframe
      ref={frame}
      src={src}
      title={`Prévia no Instagram: ${title}`}
      sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
      referrerPolicy="strict-origin-when-cross-origin"
      className="-mx-4 w-[calc(100%+2rem)] max-w-[calc(100%+2rem)] shrink-0 border-y bg-white sm:mx-0 sm:w-full sm:max-w-full sm:rounded-lg sm:border-x"
      style={{ height }}
    />
  );
}

export function PostPreview({ src, title }: { src: string; title: string }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Eye aria-hidden="true" /> Ver prévia
          <span className="sr-only"> de {title}</span>
        </Button>
      </DialogTrigger>
      <DialogContent showCloseButton={false} className="flex max-h-[92vh] flex-col gap-3 overflow-y-auto p-4 sm:max-w-md">
        <DialogTitle className="text-base leading-snug break-words">{title}</DialogTitle>
        <DialogDescription className="text-xs">A prévia vem direto do Instagram. Se não aparecer, use o link da publicação.</DialogDescription>
        <Frame src={src} title={title} />
        <DialogClose asChild>
          <Button variant="outline" className="shrink-0">
            Fechar
          </Button>
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}
