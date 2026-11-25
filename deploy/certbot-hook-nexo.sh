#!/usr/bin/env bash
# Gancho do certbot (renewal-hooks/deploy): copia o certificado do Nexo para onde o Nginx do painel le
# e recarrega o Nginx SO se a configuracao estiver valida. Age apenas no dominio do Nexo.
# Instalar em /etc/letsencrypt/renewal-hooks/deploy/nexo-copiar-cert.sh (chmod 755).
set -euo pipefail
DOM=nexo.genezi.com.br
LIVE="${RENEWED_LINEAGE:-/etc/letsencrypt/live/$DOM}"
[ "$(basename "$LIVE")" = "$DOM" ] || exit 0
S=/etc/icontainer/apps/nginx/nginx/www/sites/$DOM
mkdir -p "$S/ssl" "$S/log"
install -m 644 "$LIVE/fullchain.pem" "$S/ssl/fullchain.pem"
install -m 600 "$LIVE/privkey.pem" "$S/ssl/privkey.pem"
# So recarrega se o arquivo completo (443) ja estiver instalado e valido; na etapa 1 nao ha 443.
if grep -q "listen 443" "/etc/icontainer/apps/nginx/nginx/conf/conf.d/$DOM.conf" 2>/dev/null; then
  docker exec ic-nginx-zKPk nginx -t && docker exec ic-nginx-zKPk nginx -s reload
fi
echo "nexo: certificado copiado"
