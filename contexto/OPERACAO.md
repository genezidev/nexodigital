# Operação

Nunca escreva valor de senha, chave ou token aqui: só onde fica guardado e quem tem acesso.

## Onde roda

| Ambiente | Endereço | Onde está hospedado | Como publicar | Como voltar |
|---|---|---|---|---|
| produção | https://nexo.genezi.com.br | VPS compartilhada, `/opt/nexo` (Docker Compose; app em 127.0.0.1:3010 atrás do Nginx do painel) | blocos da release (`releases/<versao>.md`), executados pelo dono | `NEXO_VERSION` anterior e `docker compose up -d app` |
| staging | não há ambiente separado | teste de subida da imagem num banco descartável no computador | | |

## Quem é avisado

- Alertas da VPS chegam no Telegram do dono (scripts em `/opt/scripts`). O Nexo ainda não tem alerta próprio.
- Responsável: o dono. Substituto: não definido.

## Monitoramento

- Erros e logs: `docker compose -f compose.prod.yaml logs app` na VPS.
- Tarefas agendadas: `/opt/backups/nexo/tarefas.log`.
- Monitor externo do site: não há (item do roadmap).

## Rotina

| Quando | O que conferir |
|---|---|
| Toda semana | Erros nos logs; backup do dia em `/opt/backups/nexo` |
| Todo mês | `python scripts/conferir_versoes.py` e varredura de dependências (`playbook/varreduras.md`); atualizações do sistema (`docs/atualizar-vps.md`) |
| A cada três meses | `restaurar-teste.sh` na VPS; acessos revisados |
| Antes de vencer | Certificado do Nexo expira em 2027-02-23 (renovação automática ainda sem prova) |

Backup fora da VPS (Cloudflare R2, bucket `nexo-backups`, configurado em 2026-12-23): às 03:55, `/opt/nexo/enviar-backup-r2.sh` envia o backup das 03:40, baixa de volta e compara; registro em `/opt/backups/nexo/r2.log`. A chave (só esse bucket) fica em `/opt/nexo/segredos/r2.env`. Uma regra do próprio R2 (`apagar-apos-90-dias`, criada em 2026-12-23) apaga cópias com mais de 90 dias. Fontes: `deploy/enviar-backup-r2.sh` e `deploy/ligar-backup-r2.sh`.
Monitor (spec 0010, ligado em 2026-12-23): `/opt/nexo/monitor-nexo.sh` a cada 5 minutos, aviso no Telegram do dono; registro em `/opt/backups/nexo/monitor.log`. `--simular` mostra o que ele vê, `--teste` envia uma mensagem. Para desligar, remover a linha do cron. Ele roda na própria VPS: se a máquina inteira cair, não avisa.

Para restaurar numa VPS perdida: baixar o `.dump` mais novo pelo painel do Cloudflare e usar `pg_restore`, criando antes o papel `nexo_app`.

## Incidente

1. Confirmar o problema e quem é afetado.
2. Avisar o responsável e, se preciso, quem usa.
3. Conter antes de investigar: voltar a versão, como no plano de volta da release.
4. Corrigir com teste que reproduz a falha.
5. Registrar abaixo.

| Data | O que houve | Causa | Prevenção |
|---|---|---|---|

## Segundo fator do administrador: perdi o celular e os códigos

Vale a partir da versão 0.14.0. Roda dentro da VPS; troque `SEU_EMAIL` pelo e-mail da conta. Remove o segundo fator, derruba as sessões e não muda a senha. Depois, entrar com a senha e ativar de novo.

```bash
cd /opt/nexo && export NEXO_VERSION=$(grep '^NEXO_VERSION=' .env | cut -d= -f2) && docker compose -f compose.prod.yaml run --rm -e PROVISIONAR_HOST_PERMITIDO=db:5432 tools node scripts/mfa-emergencia.mjs --ambiente=producao --confirmo=producao --email=SEU_EMAIL
```

Trocar a `BETTER_AUTH_SECRET` invalida o segundo fator de todos: rodar o comando para cada administrador.

## Pedidos de quem usa (LGPD)

Procedimento ainda não escrito (item do roadmap). A exclusão definitiva de cliente existe na tela da agência.

## Acessos

| Serviço | Para quê | Quem tem acesso | Onde a credencial fica guardada |
|---|---|---|---|
| VPS | hospedagem | dono, por chave SSH com frase-senha | computador do dono |
| Segredos do app | execução | root na VPS | `/opt/nexo/segredos/` |
| Resend | e-mail | dono | painel do Resend e `app.env` |
| Cloudflare | DNS | dono | painel da Cloudflare |
