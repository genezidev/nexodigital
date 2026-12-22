// "Meus posts" (spec 0007): do link guardado na peca sai SO o codigo do post; o endereco do quadro e montado aqui.

export const INSTAGRAM_ORIGIN = "https://www.instagram.com";

const POST_PATH = /^\/(?:[A-Za-z0-9_.]{1,30}\/)?(p|reel|reels|tv)\/([A-Za-z0-9_-]{5,64})(?:\/|$)/;

/** Endereco da previa de um post ou Reel; null para perfil, story, outro site ou texto que nao e link https. */
export function instagramEmbedUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  if (url.hostname !== "instagram.com" && url.hostname !== "www.instagram.com") return null;
  const m = POST_PATH.exec(url.pathname);
  if (!m) return null;
  const kind = m[1] === "p" ? "p" : m[1] === "tv" ? "tv" : "reel";
  return `${INSTAGRAM_ORIGIN}/${kind}/${m[2]}/embed/captioned/`;
}

/** Endereco limpo do post (sem parametros de rastreio nem nome do perfil), para nao guardar o mesmo link duas vezes. */
export function instagramPostUrl(raw: string | null | undefined): string | null {
  return instagramEmbedUrl(raw)?.replace("embed/captioned/", "") ?? null;
}

const MIN_HEIGHT = 200;
const MAX_HEIGHT = 2400;

/** Altura pedida pelo quadro do Instagram (mensagem MEASURE); qualquer outra coisa e ignorada. */
export function embedHeight(origin: string, data: unknown): number | null {
  if (origin !== INSTAGRAM_ORIGIN || typeof data !== "string" || data.length > 2000) return null;
  try {
    const m = JSON.parse(data) as { type?: unknown; details?: { height?: unknown } };
    const h = m?.type === "MEASURE" ? m.details?.height : null;
    return typeof h === "number" && Number.isFinite(h) ? Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.ceil(h))) : null;
  } catch {
    return null;
  }
}
