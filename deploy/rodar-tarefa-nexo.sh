#!/usr/bin/env bash
# Dispara uma tarefa agendada do Nexo de DENTRO do container do app (o segredo nunca aparece na linha de comando).
# Uso: rodar-tarefa-nexo.sh daily   (08:00: lembretes, resumo e envio)
#      rodar-tarefa-nexo.sh drain   (a cada 5 min: lembretes agendados vencidos, fila de e-mail e fila de push)
set -euo pipefail
task="${1:-}"
case "$task" in daily|drain) ;; *) echo "uso: $0 daily|drain" >&2; exit 2 ;; esac
cd /opt/nexo
[ -f .env ] && set -a && . ./.env && set +a
docker compose -f compose.prod.yaml exec -T app node -e "fetch(\"http://127.0.0.1:3000/api/internal/jobs/\"+process.argv[1],{method:\"POST\",headers:{\"x-job-secret\":process.env.JOB_SECRET||\"\",origin:process.env.APP_URL,\"content-type\":\"application/json\"},body:\"{}\",signal:AbortSignal.timeout(120000)}).then(async r=>{console.log(new Date().toISOString(),process.argv[1],r.status,await r.text());process.exit(r.ok?0:1)}).catch(e=>{console.error(new Date().toISOString(),process.argv[1],\"erro\",e.name);process.exit(1)})" "$task"
