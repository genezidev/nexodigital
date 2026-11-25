#!/usr/bin/env bash
# Backup do banco do Nexo (pg_dump em formato custom). Guarda 14 dias em /opt/backups/nexo.
# ATENCAO: fica na MESMA VPS; copia para fora da VPS e decisao do dono (ver docs/deploy-vps.md).
set -euo pipefail
DEST=/opt/backups/nexo; mkdir -p "$DEST"; umask 077
F="$DEST/nexo-$(date +%Y%m%d-%H%M%S).dump"
docker compose -f /opt/nexo/compose.prod.yaml exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB"' > "$F"
[ -s "$F" ] || { echo "backup vazio"; rm -f "$F"; exit 1; }
find "$DEST" -name 'nexo-*.dump' -mtime +14 -delete
echo "ok $(basename "$F") $(du -h "$F" | cut -f1)"
