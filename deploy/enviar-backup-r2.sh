#!/usr/bin/env bash
# Copia o backup mais novo do banco para o Cloudflare R2, baixa de volta e confere byte a byte.
# Credenciais em $NEXO_DIR/segredos/r2.env (R2_ENDPOINT, R2_BUCKET, R2_KEY_ID, R2_SECRET). Nada e apagado no R2.
set -euo pipefail
NEXO_DIR="${NEXO_DIR:-/opt/nexo}"; BACKUP_DIR="${BACKUP_DIR:-/opt/backups/nexo}"
. "$NEXO_DIR/segredos/r2.env"
F=$(ls -1t "$BACKUP_DIR"/nexo-*.dump 2>/dev/null | head -n 1 || true)
[ -n "$F" ] || { echo "ERRO: nenhum backup em $BACKUP_DIR"; exit 1; }
[ $(( $(date +%s) - $(stat -c %Y "$F") )) -lt 93600 ] || { echo "ERRO: o backup mais novo tem mais de 26 horas"; exit 1; }
NAME=$(basename "$F"); URL="$R2_ENDPOINT/$R2_BUCKET/$NAME"
TMP=$(mktemp); trap 'rm -f "$TMP"' EXIT
# A chave vai por arquivo de configuracao, para nao aparecer na lista de processos.
r2() { curl -fsS -m 300 --aws-sigv4 "aws:amz:auto:s3" -K <(printf 'user = "%s:%s"\n' "$R2_KEY_ID" "$R2_SECRET") "$@"; }
r2 -H "x-amz-content-sha256: $(sha256sum "$F" | cut -d' ' -f1)" -T "$F" "$URL"
r2 -H "x-amz-content-sha256: UNSIGNED-PAYLOAD" -o "$TMP" "$URL"
cmp -s "$F" "$TMP" || { echo "ERRO: a copia baixada e diferente do original"; exit 1; }
echo "ok $(date +%F_%T) enviado e conferido: $NAME"
