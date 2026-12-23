#!/usr/bin/env bash
# Roda UMA vez: guarda a chave do R2 (sem mostrar), envia o backup, testa a restauracao num Postgres
# descartavel e agenda o envio diario. Uso: R2_ENDPOINT=https://<conta>.r2.cloudflarestorage.com bash ligar-backup-r2.sh
set -euo pipefail
NEXO_DIR="${NEXO_DIR:-/opt/nexo}"; BACKUP_DIR="${BACKUP_DIR:-/opt/backups/nexo}"
ENDPOINT="${R2_ENDPOINT:?informe R2_ENDPOINT}"
umask 077; mkdir -p "$NEXO_DIR/segredos"
read -r -s -p "1/2 Cole o Access Key ID e aperte Enter (nao aparece): " ID; echo
read -r -s -p "2/2 Cole o Secret Access Key e aperte Enter (nao aparece): " SECRET; echo
[[ "$ID" =~ ^[A-Za-z0-9]{32}$ ]] || { echo "ERRO: Access Key ID com formato errado (32 caracteres). Nada foi gravado."; exit 1; }
[[ "$SECRET" =~ ^[A-Za-z0-9]{64}$ ]] || { echo "ERRO: Secret Access Key com formato errado (64 caracteres). Nada foi gravado."; exit 1; }
printf 'R2_ENDPOINT=%s\nR2_BUCKET=nexo-backups\nR2_KEY_ID=%s\nR2_SECRET=%s\n' "$ENDPOINT" "$ID" "$SECRET" > "$NEXO_DIR/segredos/r2.env"
bash "$NEXO_DIR/backup-nexo.sh"
bash "$NEXO_DIR/enviar-backup-r2.sh"

echo "Testando a restauracao num banco descartavel (nao toca no banco do site)..."
F=$(ls -1t "$BACKUP_DIR"/nexo-*.dump | head -n 1); C=nexo-restore-teste
docker run -d --name "$C" --network none -e POSTGRES_HOST_AUTH_METHOD=trust postgres:18.7-bookworm >/dev/null
trap 'docker rm -f -v "$C" >/dev/null' EXIT
for i in $(seq 1 60); do docker exec "$C" pg_isready -q -h 127.0.0.1 -U postgres && break; sleep 1; done
docker exec "$C" createuser -h 127.0.0.1 -U postgres nexo_app
docker exec "$C" createdb -h 127.0.0.1 -U postgres teste
docker exec -i "$C" pg_restore -h 127.0.0.1 -U postgres -d teste --no-owner --no-privileges --exit-on-error < "$F"
docker exec "$C" psql -h 127.0.0.1 -U postgres -d teste -Atc "select 'restaurado: ' || (select count(*) from information_schema.tables where table_schema='public') || ' tabelas, ' || (select count(*) from users) || ' pessoas, ' || (select count(*) from clients) || ' clientes'"

LINHA="55 3 * * * bash $NEXO_DIR/enviar-backup-r2.sh >> $BACKUP_DIR/r2.log 2>&1"
ATUAL=$(crontab -l 2>/dev/null || true)
grep -qF "enviar-backup-r2.sh" <<<"$ATUAL" || printf '%s\n%s\n' "$ATUAL" "$LINHA" | crontab -
echo "PRONTO: envio diario agendado para 03:55."
