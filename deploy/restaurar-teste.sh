#!/usr/bin/env bash
# Prova que o backup restaura: cria um banco descartavel, restaura o dump mais recente e conta as tabelas.
set -euo pipefail
F="${1:-$(ls -t /opt/backups/nexo/nexo-*.dump | head -1)}"
C="docker compose -f /opt/nexo/compose.prod.yaml exec -T db"
$C sh -c 'dropdb -U "$POSTGRES_USER" --if-exists nexo_restore_teste && createdb -U "$POSTGRES_USER" nexo_restore_teste'
$C sh -c 'pg_restore -U "$POSTGRES_USER" -d nexo_restore_teste --no-owner --exit-on-error' < "$F"
$C sh -c "psql -U \"\$POSTGRES_USER\" -d nexo_restore_teste -Atc \"select count(*) from information_schema.tables where table_schema='public'\""
$C sh -c 'dropdb -U "$POSTGRES_USER" nexo_restore_teste'
echo "restauracao de $(basename "$F") OK"
