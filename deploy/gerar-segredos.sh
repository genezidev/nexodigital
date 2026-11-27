#!/usr/bin/env bash
# Roda UMA vez na VPS: cria /opt/nexo/segredos/{db,app,tools}.env com segredos aleatorios (chmod 600).
# Nao imprime nenhum valor. Pede a chave do Resend sem eco. Nao sobrescreve arquivos existentes.
set -euo pipefail
DIR=/opt/nexo/segredos
APP_URL="${APP_URL:-https://nexo.genezi.com.br}"
EMAIL_FROM_VALUE="${EMAIL_FROM_VALUE:-Nexo <no-reply@nexo.genezi.com.br>}"
umask 077
mkdir -p "$DIR"
if [ -e "$DIR/app.env" ]; then echo "Ja existe $DIR/app.env: nada alterado."; exit 0; fi
rnd() { openssl rand -hex "$1"; }
OWNER_PW=$(rnd 24); APP_PW=$(rnd 24)
read -r -s -p "Chave da API do Resend (re_..., nao aparece na tela): " RESEND; echo
[[ "$RESEND" =~ ^re_[A-Za-z0-9_]{10,200}$ ]] || { echo "Chave com formato invalido. Nada foi criado."; exit 1; }
cat > "$DIR/db.env" <<EOF
POSTGRES_USER=nexo
POSTGRES_DB=nexo
POSTGRES_PASSWORD=$OWNER_PW
EOF
cat > "$DIR/app.env" <<EOF
NODE_ENV=production
APP_URL=$APP_URL
DATABASE_URL=postgresql://nexo_app:$APP_PW@db:5432/nexo
BETTER_AUTH_SECRET=$(rnd 32)
STORAGE_SIGNING_SECRET=$(rnd 32)
STORAGE_LOCAL_DIR=/tmp/nexo-storage
UPLOADS_ENABLED=false
TRUST_PROXY=true
TRUSTED_IP_HEADER=x-real-ip
RESEND_API_KEY=$RESEND
EMAIL_FROM=$EMAIL_FROM_VALUE
JOB_SECRET=$(rnd 32)
EOF
cat > "$DIR/tools.env" <<EOF
NODE_ENV=production
DATABASE_MIGRATE_URL=postgresql://nexo:$OWNER_PW@db:5432/nexo
PROVISIONAR_HOST_PERMITIDO=db:5432
APP_DB_PASSWORD=$APP_PW
EOF
chmod 600 "$DIR"/*.env
echo "Criados (sem imprimir valores): $(ls "$DIR" | tr '\n' ' ')"
