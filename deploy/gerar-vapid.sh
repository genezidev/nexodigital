#!/usr/bin/env bash
# Roda UMA vez na VPS: acrescenta o par de chaves do push (VAPID) em segredos/app.env, sem imprimir nenhum valor.
# Uso: gerar-vapid.sh <imagem do nexo, ex.: nexo-app:0.10.0>
# Nao troca chaves ja existentes: trocar invalida as notificacoes de todos os aparelhos ja ativados.
set -euo pipefail
image="${1:-}"
[ -n "$image" ] || { echo "uso: $0 <imagem>" >&2; exit 2; }
FILE="${APP_ENV_FILE:-/opt/nexo/segredos/app.env}"
[ -f "$FILE" ] || { echo "Nao encontrei $FILE: nada alterado." >&2; exit 1; }
if grep -q '^VAPID_' "$FILE"; then echo "Ja existem chaves VAPID: nada alterado."; exit 0; fi
lines=$(docker run --rm --network none --entrypoint node "$image" -e 'const k=require("node:crypto").generateKeyPairSync("ec",{namedCurve:"prime256v1"}).privateKey.export({format:"jwk"});const b=s=>Buffer.from(s,"base64url");process.stdout.write("VAPID_PUBLIC_KEY="+Buffer.concat([Buffer.from([4]),b(k.x),b(k.y)]).toString("base64url")+"\nVAPID_PRIVATE_KEY="+k.d+"\n")')
[ "$(printf '%s\n' "$lines" | grep -cE '^VAPID_PUBLIC_KEY=[A-Za-z0-9_-]{87}$|^VAPID_PRIVATE_KEY=[A-Za-z0-9_-]{43}$')" = 2 ] || { echo "Chaves geradas em formato inesperado: nada alterado." >&2; exit 1; }
# garante quebra de linha antes de acrescentar (nao pode colar na ultima variavel)
[ -z "$(tail -c1 "$FILE")" ] || printf '\n' >> "$FILE"
printf '%s\n' "$lines" >> "$FILE"
echo "Chaves VAPID acrescentadas (variaveis VAPID_ no arquivo: $(grep -c '^VAPID_' "$FILE")). Recrie o container do app para valer."
