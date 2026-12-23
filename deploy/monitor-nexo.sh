#!/usr/bin/env bash
# Monitor do Nexo (spec 0010): roda a cada 5 minutos pelo cron e avisa no Telegram quando um problema comeca,
# a cada 6 horas enquanto durar e quando volta ao normal. Nao leva dado de cliente, log nem segredo na mensagem.
# Uso: monitor-nexo.sh            (verifica e avisa)
#      monitor-nexo.sh --simular  (mostra o que veria, sem enviar nem gravar)
#      monitor-nexo.sh --teste    (envia uma mensagem de teste)
set -uo pipefail
NEXO_DIR="${NEXO_DIR:-/opt/nexo}"; BACKUP_DIR="${BACKUP_DIR:-/opt/backups/nexo}"
STATE="${STATE_DIR:-$BACKUP_DIR/monitor}"; SITE="${SITE_HOST:-nexo.genezi.com.br}"
TELEGRAM_ENV="${TELEGRAM_ENV:-/opt/scripts/telegram.env}"
MODE="${1:-}"; NOW="${NOW_EPOCH:-$(date +%s)}"
mkdir -p "$STATE"

send() { # $1 = texto
  [ "$MODE" = "--simular" ] && { echo "AVISARIA: $1"; return 0; }
  local token chat
  token=$(. "$TELEGRAM_ENV" 2>/dev/null; echo "${TELEGRAM_BOT_TOKEN:-${TELEGRAM_TOKEN:-${BOT_TOKEN:-${TOKEN:-}}}}")
  chat=$(. "$TELEGRAM_ENV" 2>/dev/null; echo "${TELEGRAM_CHAT_ID:-${CHAT_ID:-}}")
  if [ -z "$token" ] || [ -z "$chat" ]; then
    echo "ERRO: nao achei token/chat em $TELEGRAM_ENV. Nomes definidos la: $(sed -n 's/^\(export \)\{0,1\}\([A-Za-z_][A-Za-z0-9_]*\)=.*/\2/p' "$TELEGRAM_ENV" 2>/dev/null | tr '\n' ' ')"
    return 1
  fi
  curl -fsS -m 20 -o /dev/null -K <(printf 'url = "https://api.telegram.org/bot%s/sendMessage"\n' "$token") \
    --data-urlencode "chat_id=$chat" --data-urlencode "text=$1"
}

# check <chave> <rodadas seguidas> <problema: texto, ou vazio se esta tudo bem> <nome>
check() {
  local f="$STATE/$1" since=0 count=0 told=0
  [ -f "$f" ] && read -r since count told < "$f"
  if [ -z "$3" ]; then
    [ "$MODE" = "--simular" ] && { echo "ok   $4"; return; }
    if [ "$told" -gt 0 ]; then send "Nexo: voltou ao normal - $4." || return; fi
    rm -f "$f"; return
  fi
  [ "$since" -gt 0 ] || since=$NOW
  count=$((count + 1))
  [ "$MODE" = "--simular" ] && { echo "FALHA $4: $3"; return; }
  if [ "$count" -ge "$2" ] && [ $((NOW - told)) -ge 21600 ]; then
    send "Nexo: $3 (desde $(date -d "@$since" '+%d/%m %H:%M'))." && told=$NOW
  fi
  echo "$since $count $told" > "$f"
}

if [ "$MODE" = "--teste" ]; then send "Nexo: mensagem de teste do monitor." && echo "enviada"; exit; fi

dc() { docker compose -f "$NEXO_DIR/compose.prod.yaml" --project-directory "$NEXO_DIR" "$@"; }
age() { echo $((NOW - $(stat -c %Y "$1"))); }

code=$(curl -s -m 20 -o /dev/null -w '%{http_code}' "https://$SITE/login"); p=""
[ "$code" = "200" ] || p="o site nao responde (codigo $code)"
check site 2 "$p" "site"

for s in app db; do
  h=$(docker inspect -f '{{if .State.Running}}{{if .State.Health}}{{.State.Health.Status}}{{else}}running{{end}}{{else}}parado{{end}}' "nexo-$s-1" 2>/dev/null) || h=ausente
  p=""; case "$h" in healthy|running|starting) ;; *) p="o container $s esta ${h:-ausente}" ;; esac
  check "container-$s" 2 "$p" "container $s"
done

LOG="$BACKUP_DIR/tarefas.log"
last=$(grep -E '^[0-9TZ:.-]+ drain ' "$LOG" 2>/dev/null | tail -n 1); p=""
if [ -z "$last" ] || [ $((NOW - $(date -d "${last%% *}" +%s 2>/dev/null || echo 0))) -gt 900 ]; then p="a tarefa de 5 minutos nao roda ha mais de 15 minutos"
elif ! grep -q ' drain 200 .*"errors":\[\]' <<<"$last"; then p="a tarefa de 5 minutos terminou com erro"; fi
check drain 1 "$p" "tarefa de 5 minutos"

today=$(date -d "@$NOW" +%F); p=""
if [ "$(date -d "@$NOW" +%H%M)" -ge 0830 ]; then
  last=$(grep -E '^[0-9TZ:.-]+ daily ' "$LOG" 2>/dev/null | tail -n 1)
  if [ -z "$last" ] || [ "$(date -d "${last%% *}" +%F 2>/dev/null)" != "$today" ]; then p="a tarefa diaria de hoje nao rodou"
  elif ! grep -q ' daily 200 .*"errors":\[\]' <<<"$last"; then p="a tarefa diaria terminou com erro"; fi
  check daily 1 "$p" "tarefa diaria"
fi

p=""; grep -E ' (drain|daily) ' "$LOG" 2>/dev/null | tail -n 1 | grep -qE '"failed":[1-9]' && p="a ultima tarefa teve envio de e-mail ou notificacao que falhou"
check envios 1 "$p" "envio de e-mail e notificacao"

F=$(ls -1t "$BACKUP_DIR"/nexo-*.dump 2>/dev/null | head -n 1); p=""
if [ -z "$F" ] || [ ! -s "$F" ] || [ "$(age "$F")" -gt 93600 ]; then p="o backup do banco esta atrasado ou vazio"; fi
check backup 1 "$p" "backup do banco"

if [ -f "$NEXO_DIR/segredos/r2.env" ]; then
  R="$BACKUP_DIR/r2.log"; p=""
  if [ -f "$R" ]; then
    { [ "$(age "$R")" -gt 93600 ] || ! tail -n 1 "$R" | grep -q '^ok '; } && p="a copia do backup no Cloudflare falhou"
  elif [ "$(age "$NEXO_DIR/segredos/r2.env")" -gt 93600 ]; then p="a copia do backup no Cloudflare nunca rodou"; fi
  check r2 1 "$p" "copia do backup no Cloudflare"
fi

n=$(dc logs app --since 10m --no-log-prefix 2>/dev/null | grep -ciE '\berror\b|unhandled|⨯'); p=""
[ "$n" -ge 3 ] && p="o aplicativo registrou $n erros nos ultimos 10 minutos"
check erros 1 "$p" "erros do aplicativo"

p=""
if [ "$code" = "200" ]; then
  echo | openssl s_client -connect "$SITE:443" -servername "$SITE" 2>/dev/null | openssl x509 -noout -checkend 1209600 >/dev/null 2>&1 || p="o certificado do site vence em menos de 14 dias"
fi
check certificado 1 "$p" "certificado do site"
