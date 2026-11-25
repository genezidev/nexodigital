# E-mail (Resend) e subdomínio

O app envia dois e-mails: convite (admin e dono do cliente) e redefinição de senha. Sem `RESEND_API_KEY` e `EMAIL_FROM`, o envio fica indisponível: a recuperação de senha mostra "indisponível" e o link do convite é copiado à mão (comportamento anterior). O link do convite continua aparecendo para copiar mesmo quando o e-mail foi enviado.

## Cloudflare (domínio `genezi.com.br`)
1. DNS → Records → Add record: tipo **A**, nome `nexo`, IPv4 da VPS, **DNS only** até o HTTPS da VPS funcionar. O site `www` não é tocado.
2. Depois do HTTPS: ligar o proxy (nuvem laranja), SSL/TLS em **Full (strict)** e seguir `docs/proxy-e-ip.md` (`TRUST_PROXY=true`, `TRUSTED_IP_HEADER=cf-connecting-ip`).

## Resend
1. Domains → Add Domain → `nexo.genezi.com.br`, região São Paulo (sa-east-1).
2. Criar na Cloudflare os registros que o Resend mostrar (DKIM em `resend._domainkey.nexo`, MX e SPF em `send.nexo`), todos **DNS only**. Verify no Resend.
3. Opcional, recomendado: registro TXT `_dmarc.nexo` com `v=DMARC1; p=none; rua=mailto:<seu e-mail>`.
4. API Keys → Create: permissão **Sending access**, restrita ao domínio. A chave aparece uma vez.

## Variáveis (só em `app/.env` local e no `.env` da VPS; nunca no Git nem no chat)
- `RESEND_API_KEY=re_...`
- `EMAIL_FROM=Nexo <no-reply@nexo.genezi.com.br>`
- `APP_URL=https://nexo.genezi.com.br` (os links dos e-mails usam esta origem).

## Limites do plano gratuito
100 e-mails/dia, 3.000/mês, 1 domínio. Falha ou recusa do Resend nunca derruba o convite nem a recuperação: o convite devolve `emailSent: false` e o link; a recuperação responde igual para qualquer e-mail (não revela se a conta existe) e registra só o nome do erro, sem e-mail, token ou chave.
