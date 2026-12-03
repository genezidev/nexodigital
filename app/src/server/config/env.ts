import { z } from "zod";
import { isValidMediaHostEntry } from "@/server/domain/media-link";
import { INTERNAL_IP_HEADER, isValidProxyEntry } from "@/server/http/client-ip";

// Variaveis do SERVIDOR (nenhuma tem prefixo NEXT_PUBLIC_). Validadas na primeira leitura:
// ausente ou invalida impede o uso, com mensagem que diz qual variavel falta (sem imprimir valores).
const csv = (value: string | undefined) =>
  (value ?? "")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Producao so aceita https; http so para teste local explicito (host de loopback + ALLOW_INSECURE_LOCAL_APP_URL=true). */
function emptyToUndefined(v: unknown): unknown {
  return typeof v === "string" && v.trim() === "" ? undefined : v;
}

export function isAcceptableProductionAppUrl(appUrl: string, allowInsecureLocal: boolean): boolean {
  let u: URL;
  try {
    u = new URL(appUrl);
  } catch {
    return false;
  }
  if (u.protocol === "https:") return true;
  return u.protocol === "http:" && allowInsecureLocal && LOOPBACK_HOSTS.has(u.hostname);
}

const schema = z
  .object({
    NODE_ENV: z.string().optional(),
    DATABASE_URL: z.string().min(1),
    BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET precisa ter 32+ caracteres"),
    // Origem publica do app. Fora de producao o padrao e http://localhost:3000. Em PRODUCAO e obrigatoria e https
    // (B-8: cookie Secure, origem confiavel e links de convite dependem dela); ver ALLOW_INSECURE_LOCAL_APP_URL.
    APP_URL: z.string().url().optional(),
    // Escape so para teste automatizado em maquina local: aceita http em producao SE o host for localhost/127.0.0.1/[::1].
    // Num servidor real (dominio de verdade) a variavel nao tem efeito e a partida continua recusada.
    ALLOW_INSECURE_LOCAL_APP_URL: z.enum(["true", "false"]).optional(),
    // Em producao a escolha e OBRIGATORIA e explicita (ausente = o app nao inicia). true so atras de proxy
    // reverso confiavel que sobrescreve TRUSTED_IP_HEADER; false = nenhum cabecalho de IP vale (docs/proxy-e-ip.md).
    TRUST_PROXY: z.enum(["true", "false"]).optional(),
    // Cabecalho com o IP do cliente que SO o proxy define (padrao x-real-ip; Cloudflare: cf-connecting-ip).
    TRUSTED_IP_HEADER: z
      .string()
      .regex(/^[A-Za-z0-9-]{1,64}$/, "TRUSTED_IP_HEADER precisa ser um nome de cabecalho simples")
      .transform((v) => v.toLowerCase())
      .refine((v) => v !== INTERNAL_IP_HEADER, "TRUSTED_IP_HEADER reservado")
      .default("x-real-ip"),
    // Lista (virgulas) de IPs/CIDRs dos proxies proprios. Opcional; so para cabecalhos com cadeia (x-forwarded-for).
    TRUSTED_PROXIES: z
      .string()
      .max(1000)
      .optional()
      .refine((v) => csv(v).length <= 32 && csv(v).every(isValidProxyEntry), "TRUSTED_PROXIES precisa listar IPs ou CIDRs validos"),
    // Tentativas de login por janela de 60 s e por IP. Padrao 5; so suba em testes automatizados.
    AUTH_SIGNIN_RATE_MAX: z.coerce.number().int().min(1).max(1000).default(5),
    // Falhas de login por (e-mail, IP) em 15 min. Padrao 10; zerado quando o login der certo.
    AUTH_SIGNIN_EMAIL_MAX: z.coerce.number().int().min(1).max(100000).default(10),
    // Teto de falhas por e-mail em 15 min, de qualquer IP (so contra ataque distribuido). Padrao 100.
    AUTH_SIGNIN_EMAIL_GLOBAL_MAX: z.coerce.number().int().min(1).max(100000).default(100),
    // ---- Armazenamento privado de arquivos (R-5, D-0015). Somente nomes aqui; valores em app/.env. ----
    // Motor: so "local" existe nesta entrega (driver S3 documentado em docs/armazenamento.md).
    STORAGE_DRIVER: z.enum(["local"]).default("local"),
    // Pasta do driver de disco: FORA de public/ e fora do Git. Em producao, caminho absoluto.
    STORAGE_LOCAL_DIR: z.string().min(1).max(500).optional(),
    // Segredo das URLs assinadas (HMAC). Em dev/teste, se ausente, deriva do BETTER_AUTH_SECRET; em producao e obrigatorio.
    STORAGE_SIGNING_SECRET: z.string().min(32, "STORAGE_SIGNING_SECRET precisa ter 32+ caracteres").optional(),
    // Tamanho maximo por tipo, em MB (aceita fracao so para teste). Padroes da spec: 20, 50, 2048.
    MAX_IMAGE_MB: z.coerce.number().positive().max(10240).default(20),
    MAX_PDF_MB: z.coerce.number().positive().max(10240).default(50),
    MAX_VIDEO_MB: z.coerce.number().positive().max(10240).default(2048),
    // Validade das URLs assinadas: alvo de envio (video grande) e download (curtissima).
    UPLOAD_URL_TTL_SECONDS: z.coerce.number().int().min(5).max(3600).default(900),
    DOWNLOAD_URL_TTL_SECONDS: z.coerce.number().int().min(5).max(600).default(60),
    // Limites por usuario: pedidos de alvo de envio e de link de download, por janela de 10 minutos.
    UPLOAD_RATE_MAX: z.coerce.number().int().min(1).max(100000).default(60),
    DOWNLOAD_RATE_MAX: z.coerce.number().int().min(1).max(100000).default(300),
    // Quantos envios pendentes cada pessoa pode ter ao mesmo tempo.
    MAX_PENDING_UPLOADS_PER_USER: z.coerce.number().int().min(1).max(1000).default(10),
    // Cota de armazenamento por cliente em MB (DISPONIVEL + pendentes declarados). 0 desliga a conferencia.
    // Padrao 10 GB: dimensione pelo volume e pelo numero de clientes (docs/armazenamento.md).
    STORAGE_CLIENT_QUOTA_MB: z.coerce.number().min(0).max(10_000_000).default(10240),
    // Teto GLOBAL (soma de todos os clientes) em MB; 0 desliga. Padrao 100 GB: ajuste ao tamanho do volume dedicado.
    STORAGE_GLOBAL_QUOTA_MB: z.coerce.number().min(0).max(100_000_000).default(102400),
    // Espaco livre minimo que o volume precisa manter DEPOIS de aceitar o arquivo, em MB; 0 desliga. Padrao 2 GB.
    STORAGE_MIN_FREE_MB: z.coerce.number().min(0).max(100_000_000).default(2048),
    // Lixeira da limpeza (M-A): orfao vai para `.trash/` e so e apagado depois destes dias.
    STORAGE_TRASH_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(30),
    // Limpeza aborta (nada e movido) se achar mais orfaos que isto, ou mais que esta proporcao dos objetos da pasta.
    CLEANUP_MAX_ORPHANS: z.coerce.number().int().min(0).max(1_000_000).default(20),
    CLEANUP_MAX_ORPHAN_RATIO: z.coerce.number().min(0).max(1).default(0.1),
    // Limites por PESSOA (janela de 10 min) das demais mutacoes (B-5). Cada um e configuravel.
    UPLOAD_PUT_RATE_MAX: z.coerce.number().int().min(1).max(100000).default(120),
    DECISION_RATE_MAX: z.coerce.number().int().min(1).max(100000).default(60),
    COMMENT_RATE_MAX: z.coerce.number().int().min(1).max(100000).default(60),
    RECORDING_RATE_MAX: z.coerce.number().int().min(1).max(100000).default(20),
    CONTENT_CREATE_RATE_MAX: z.coerce.number().int().min(1).max(100000).default(120),
    // D-0025: midia por LINK externo. O envio de arquivo (todo o bloco de armazenamento acima) fica desligado por padrao;
    // so `true` liga as rotas de pedido, envio e download de arquivo e a interface de upload.
    UPLOADS_ENABLED: z.enum(["true", "false"]).default("false"),
    // Servicos extras aceitos nos links de midia (CSV de dominios, sem esquema nem caminho), somados a lista padrao
    // de domain/media-link.ts. Valor invalido derruba a partida (mensagem so cita o nome da variavel).
    MEDIA_LINK_EXTRA_HOSTS: z
      .string()
      .max(2000)
      .optional()
      .refine((v) => csv(v).length <= 32 && csv(v).every((h) => isValidMediaHostEntry(h.toLowerCase())), "MEDIA_LINK_EXTRA_HOSTS precisa listar dominios simples (sem esquema, porta ou caminho)"),
    // Limite por pessoa (janela de 10 min) para cadastrar e remover links de midia.
    MEDIA_LINK_RATE_MAX: z.coerce.number().int().min(1).max(100000).default(60),
    // Limite por pessoa (janela de 10 min) para convidar e gerenciar a equipe do proprio cliente (D-0026).
    TEAM_RATE_MAX: z.coerce.number().int().min(1).max(100000).default(20),
    // Limite por pessoa (janela de 10 min) para marcar avisos do sino como lidos.
    NOTIFICATION_RATE_MAX: z.coerce.number().int().min(1).max(100000).default(120),
    // Limite por pessoa (janela de 10 min) para as acoes do financeiro (criar, emitir, registrar pagamento, estornar...).
    FINANCE_RATE_MAX: z.coerce.number().int().min(1).max(100000).default(60),
    // Tarefas agendadas (cron da VPS chama /api/internal/jobs/*). Sem JOB_SECRET a rota nao existe (404).
    JOB_SECRET: z.preprocess(emptyToUndefined, z.string().min(32, "JOB_SECRET precisa ter 32 caracteres ou mais").max(200).optional()),
    // Teto de e-mails por dia (o plano gratis do Resend aceita 100); o resto fica na fila para o dia seguinte.
    EMAIL_DAILY_LIMIT: z.coerce.number().int().min(1).max(100000).default(90),
    // Fuso do "dia" do resumo diario (a data que entra na chave de deduplicacao).
    DIGEST_TIMEZONE: z.string().min(3).max(60).default("America/Maceio"),
    // Dominios autorizados para link de gravacao (CSV). Vazio = lista padrao do codigo (domain/external-link.ts).
    RECORDING_LINK_DOMAINS: z.string().max(2000).optional(),
    // ---- Push no aparelho (spec 0006). Par de chaves VAPID gerado no proprio servidor; sem os dois, o push fica indisponivel. ----
    VAPID_PUBLIC_KEY: z.preprocess(emptyToUndefined, z.string().regex(/^[A-Za-z0-9_-]{87}$/, "VAPID_PUBLIC_KEY invalida").optional()),
    VAPID_PRIVATE_KEY: z.preprocess(emptyToUndefined, z.string().regex(/^[A-Za-z0-9_-]{43}$/, "VAPID_PRIVATE_KEY invalida").optional()),
    // ---- E-mail transacional pelo Resend (convite e recuperacao de senha). Valores so em app/.env. ----
    // Sem os dois, o envio fica indisponivel (a interface avisa e o link do convite e copiado a mao).
    // Valor vazio (ex.: copiado do .env.example) conta como ausente.
    RESEND_API_KEY: z.preprocess(emptyToUndefined, z.string().regex(/^re_[A-Za-z0-9_]{10,200}$/, "RESEND_API_KEY invalida").optional()),
    // Remetente de um dominio verificado no Resend. Ex.: Nexo <no-reply@nexo.genezi.com.br>
    EMAIL_FROM: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .max(200)
        .regex(/^(?:[^<>\r\n]{1,80} <)?[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}>?$/, "EMAIL_FROM invalido")
        .optional(),
    ),
    // So para teste automatizado: endereco da API. https, ou http em loopback.
    RESEND_API_URL: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .url()
        .refine((v) => v.startsWith("https://") || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/.test(v), "RESEND_API_URL precisa ser https")
        .default("https://api.resend.com"),
    ),
  })
  .superRefine((value, ctx) => {
    if (value.NODE_ENV === "production" && value.TRUST_PROXY === undefined) {
      ctx.addIssue({ code: "custom", path: ["TRUST_PROXY"], message: "TRUST_PROXY precisa ser definido (true ou false) em producao" });
    }
    if (Boolean(value.VAPID_PUBLIC_KEY) !== Boolean(value.VAPID_PRIVATE_KEY)) {
      ctx.addIssue({ code: "custom", path: ["VAPID_PRIVATE_KEY"], message: "VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY precisam ser definidos juntos" });
    }
    if (Boolean(value.RESEND_API_KEY) !== Boolean(value.EMAIL_FROM)) {
      ctx.addIssue({ code: "custom", path: ["EMAIL_FROM"], message: "RESEND_API_KEY e EMAIL_FROM precisam ser definidos juntos" });
    }
    if (value.NODE_ENV === "production" && !value.STORAGE_SIGNING_SECRET) {
      ctx.addIssue({ code: "custom", path: ["STORAGE_SIGNING_SECRET"], message: "STORAGE_SIGNING_SECRET precisa ser definido em producao" });
    }
    if (value.NODE_ENV === "production") {
      if (!value.APP_URL) {
        ctx.addIssue({ code: "custom", path: ["APP_URL"], message: "APP_URL precisa ser definido em producao (https)" });
      } else if (!isAcceptableProductionAppUrl(value.APP_URL, value.ALLOW_INSECURE_LOCAL_APP_URL === "true")) {
        ctx.addIssue({ code: "custom", path: ["APP_URL"], message: "APP_URL precisa ser https em producao" });
      }
    }
  })
  .transform((value) => ({
    ...value,
    APP_URL: value.APP_URL ?? "http://localhost:3000",
    TRUST_PROXY: value.TRUST_PROXY ?? "false",
    TRUSTED_PROXIES: csv(value.TRUSTED_PROXIES),
    UPLOADS_ENABLED: value.UPLOADS_ENABLED === "true",
    MEDIA_LINK_EXTRA_HOSTS: csv(value.MEDIA_LINK_EXTRA_HOSTS).map((d) => d.toLowerCase()),
    RECORDING_LINK_DOMAINS: csv(value.RECORDING_LINK_DOMAINS).map((d) => d.toLowerCase()),
  }));

export type ServerEnv = z.output<typeof schema>;

let cache: ServerEnv | undefined;

export function getServerEnv(source: NodeJS.ProcessEnv = process.env): ServerEnv {
  if (source === process.env && cache) return cache;
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const nomes = [...new Set(parsed.error.issues.map((i) => i.path.join(".")))].join(", ");
    throw new Error(`Configuracao invalida ou ausente: ${nomes}`);
  }
  if (source === process.env) cache = parsed.data;
  return parsed.data;
}
