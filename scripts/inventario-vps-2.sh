#!/usr/bin/env bash
# Inventario complementar (SOMENTE LEITURA): nada e alterado, nenhum segredo e impresso.
echo "## Firewall"; ufw status verbose 2>&1 | head -30
echo; echo "## Nginx: sites ativos, portas e destinos (so linhas de interesse)"
ls /etc/nginx/sites-enabled /etc/nginx/conf.d 2>&1
nginx -T 2>/dev/null | grep -E "^\s*(server_name|listen|proxy_pass|ssl_certificate |include .*sites)" | sed 's/^\s*//' | sort | uniq -c | sort -rn | head -60
echo; echo "## Certificados (certbot / acme)"
command -v certbot; certbot certificates 2>&1 | grep -E "Certificate Name|Domains|Expiry" | head -30
ls /root/.acme.sh 2>/dev/null | head
echo; echo "## Docker: containers e portas publicadas"
docker ps --format '{{.Names}}\t{{.Image}}\t{{.Ports}}\t{{.Status}}' 2>&1
docker volume ls 2>&1 | head -20
echo; echo "## Memoria por processo (top 12)"
ps -eo pid,comm,%mem,rss --sort=-rss | head -13
echo; echo "## pm2"
pm2 list 2>&1 | head -30
echo; echo "## Quem escuta nas portas gerais"
ss -ltnp 2>/dev/null | awk 'NR==1 || $4 !~ /^127\./ && $4 !~ /^\[::1\]/' | sed -E 's/users:\(\("([^"]+)".*/\1/' | head -30
echo; echo "## PostgreSQL do host"
systemctl list-units --type=service 2>/dev/null | grep -i postgres
ls /etc/postgresql 2>&1
echo; echo "## Backups e cron (so nomes)"
crontab -l 2>&1 | grep -v '^#' | sed -E 's/(PASS|TOKEN|KEY|SECRET)[^ ]*/\1=***/Ig' | head -20
ls /etc/cron.d 2>&1
echo; echo "## Usuarios com shell e chaves SSH"
awk -F: '$7 ~ /(bash|sh)$/ {print $1}' /etc/passwd
ls -la /root/.ssh 2>&1 | awk '{print $1, $9}'
grep -E "^(PasswordAuthentication|PermitRootLogin)" /etc/ssh/sshd_config /etc/ssh/sshd_config.d/* 2>/dev/null
echo; echo "## Disco por pasta (top)"
du -xh --max-depth=1 /var /opt /home /root 2>/dev/null | sort -rh | head -12
echo; echo "Fim."
