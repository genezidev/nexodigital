# Publicar o Nexo na VPS (Nginx do painel + Docker)

VPS compartilhada com outros projetos (casaperto, app-do-fezao). Regra: **não tocar no que já existe**. O Nexo entra com um arquivo novo no Nginx do painel (`/etc/icontainer/apps/nginx/nginx/conf/conf.d/nexo.genezi.com.br.conf`), um banco PostgreSQL 18.7 próprio em container (sem porta publicada) e o app em container na porta local `127.0.0.1:3010`.

Cada passo abaixo é executado pelo dono (terminal do VS Code Remote SSH). Nada é aplicado sem a confirmação dele.

## 0. Antes de tudo (segurança de acesso)
Entrar por chave SSH e desligar a senha do root (`playbook/vps.md`), sem fechar a sessão atual antes de testar a nova. Fazer com o dono, passo a passo.

## 1. Pastas e código na VPS
```bash
mkdir -p /opt/nexo /opt/backups/nexo && chmod 700 /opt/nexo
```
Do computador (PowerShell), enviar a imagem e os arquivos de `deploy/` (a imagem é construída fora da VPS, que tem pouca memória livre):
```powershell
docker save nexo-app:<versao> | gzip > nexo-app.tar.gz   # no Git Bash
scp nexo-app.tar.gz root@IP:/opt/nexo/
scp deploy/compose.prod.yaml deploy/gerar-segredos.sh deploy/backup-nexo.sh deploy/restaurar-teste.sh root@IP:/opt/nexo/
```
Na VPS: `gunzip -c /opt/nexo/nexo-app.tar.gz | docker load`.

## 2. Segredos (nunca no Git nem no chat)
```bash
cd /opt/nexo && bash gerar-segredos.sh
```
Cria `/opt/nexo/segredos/{db,app,tools}.env` (chmod 600). O app não recebe a credencial do dono do banco; ela só existe em `tools.env`.

## 3. Banco, migrations e primeiro ADMIN
```bash
export NEXO_VERSION=<versao>
docker compose -f compose.prod.yaml up -d db
docker compose -f compose.prod.yaml run --rm tools node node_modules/prisma/build/index.js migrate deploy
docker compose -f compose.prod.yaml run --rm tools node scripts/provisionar-producao.mjs --ambiente=producao --confirmo=producao
```
O provisionamento pergunta e-mail, nome e senha do administrador (sem eco). Ver `docs/runbook-producao.md`.

## 4. App
```bash
docker compose -f compose.prod.yaml up -d app
curl -sI http://127.0.0.1:3010/login | head -1
```

## 5. Nginx e certificado (duas etapas, nessa ordem)
Etapa 1 (só porta 80, para emitir o certificado):
```bash
CONF=/etc/icontainer/apps/nginx/nginx/conf/conf.d
cp nexo.genezi.com.br.http.conf $CONF/nexo.genezi.com.br.conf
docker exec ic-nginx-zKPk nginx -t && docker exec ic-nginx-zKPk nginx -s reload
certbot certonly --webroot -w /etc/icontainer/apps/nginx/nginx/root -d nexo.genezi.com.br
```
Copiar o certificado para onde o Nginx do painel lê, com gancho de renovação **só para este domínio**:
```bash
S=/etc/icontainer/apps/nginx/nginx/www/sites/nexo.genezi.com.br; mkdir -p $S/ssl $S/log
```
O gancho (`/etc/letsencrypt/renewal-hooks/deploy/nexo-copiar-cert.sh`) copia `fullchain.pem` e `privkey.pem` de `/etc/letsencrypt/live/nexo.genezi.com.br/` para `$S/ssl/` e recarrega o Nginx, e só age quando `RENEWED_LINEAGE` é este domínio.

Etapa 2 (só depois de o certificado existir): trocar o arquivo pelo `nexo.genezi.com.br.conf` completo, rodar `nginx -t` e só então recarregar. **Se `nginx -t` falhar, não recarregue**: o Nginx é compartilhado com os outros sites.

## 5b. Versão fixa para o compose
O compose exige `NEXO_VERSION`. Grave em `/opt/nexo/.env` (`NEXO_VERSION=<versao>`, chmod 600) para que cron e comandos sem a variável exportada funcionem; ao publicar outra versão, atualize esse arquivo.

## 6. Backup e prova de restauração
```bash
bash /opt/nexo/backup-nexo.sh && bash /opt/nexo/restaurar-teste.sh
```
Agendar no cron (03:40, depois do backup do casaperto às 03:20) só depois de a restauração ter passado: `40 3 * * * /bin/bash /opt/nexo/backup-nexo.sh >> /opt/backups/nexo/backup.log 2>&1`. Cópia **fora da VPS**: decisão do dono (hoje os backups ficam na mesma máquina).

## 6b. Tarefas agendadas (e-mail e lembretes, fase 4)
O app não agenda nada sozinho: o cron da VPS chama `rodar-tarefa-nexo.sh`, que entra no container e dispara a rota interna com o `JOB_SECRET` (que nunca aparece na linha de comando). Sem `JOB_SECRET` a rota responde 404.
1. Em instalação nova, `gerar-segredos.sh` já cria o `JOB_SECRET`. Em instalação existente, acrescente-o sem mostrar o valor: `echo "JOB_SECRET=$(openssl rand -hex 32)" >> /opt/nexo/segredos/app.env` e recrie o app (`docker compose -f compose.prod.yaml up -d app`).
2. Copie o script: `scp deploy/rodar-tarefa-nexo.sh root@IP:/opt/nexo/` e `chmod 700 /opt/nexo/rodar-tarefa-nexo.sh`.
3. Teste à mão: `bash /opt/nexo/rodar-tarefa-nexo.sh daily` (deve imprimir `200` e só contagens).
4. Cron (fuso da VPS; confira com `date`, Maceió é UTC-3 e não tem horário de verão): resumo e lembretes às 08:00 e envio da fila a cada 5 minutos.
```
0 8 * * * /bin/bash /opt/nexo/rodar-tarefa-nexo.sh daily >> /opt/backups/nexo/tarefas.log 2>&1
*/5 * * * * /bin/bash /opt/nexo/rodar-tarefa-nexo.sh drain >> /opt/backups/nexo/tarefas.log 2>&1
```
Ajuste `EMAIL_DAILY_LIMIT` (padrão 90, o plano grátis do Resend aceita 100 por dia) e `DIGEST_TIMEZONE` (padrão `America/Maceio`) em `app.env` se precisar. O que passar do teto fica na fila e sai no dia seguinte; e-mail parado há mais de 48 h expira.

## 7. Volta atrás
- App: `NEXO_VERSION=<anterior> docker compose -f compose.prod.yaml up -d app` (a imagem anterior fica na VPS).
- Banco: restaurar o dump feito antes da migration (as `.down.sql` são só para dev e teste).
- Nginx: remover `nexo.genezi.com.br.conf`, `nginx -t`, recarregar. Os outros sites não são afetados.

## Limites conhecidos
Cloudflare em modo "DNS only" (sem proxy) por enquanto; CSP com nonce ainda não existe (B-3); MFA do admin na fase 5; envio de arquivo desligado (`UPLOADS_ENABLED=false`, mídia por link).
