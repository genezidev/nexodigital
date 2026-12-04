# Atualizar o sistema da VPS e reiniciar

Roteiro para a VPS de produção, que é **compartilhada** (Nexo, casaperto, app-do-fezao, Nginx do painel, tarefas e avisos). O dono executa, um bloco por vez, e só passa ao seguinte depois da saída conferida. Estado em 2026-12-03: `System restart required`, 32 atualizações (2 de segurança padrão). **Ainda não executado.**

Reiniciar derruba todos os sites por alguns minutos. Escolher um horário calmo, fora das 08:00–09:30 (resumos e avisos agendados) e das 03:20–03:40 (backups).

## Etapa 1: inspeção (não muda o sistema)

Só atualiza a lista de pacotes; nada é instalado nem reiniciado. Não imprime variáveis de ambiente nem segredos.

```bash
{
echo "== sistema"; . /etc/os-release; echo "$PRETTY_NAME"; uname -r; uptime -p; sort -u /var/run/reboot-required.pkgs 2>/dev/null | tr '\n' ' '; echo
echo "== atualizacoes"; apt-get update -qq; apt-get -s upgrade | sed -n '/kept back\|deferred/,/^[0-9A-Z]/p'; apt-get -s upgrade | awk '/^Inst/{print $2}' | tr '\n' ' '; echo; apt-get -s upgrade | grep -E '^[0-9]+ upgraded'; echo "retidos: $(apt-mark showhold | tr '\n' ' ')"
echo "== servicos"; for s in docker containerd nginx icontainer ssh ssh.socket cron redis-server postgresql pm2-root ufw certbot.timer; do printf '%-14s boot=%s agora=%s\n' "$s" "$(systemctl is-enabled "$s" 2>/dev/null)" "$(systemctl is-active "$s" 2>/dev/null)"; done
echo "== outros em execucao"; systemctl list-units --type=service --state=running --no-legend --plain | awk '{print $1}' | tr '\n' ' '; echo
echo "== containers"; docker ps -aq | xargs -r docker inspect -f '{{.Name}} restart={{.HostConfig.RestartPolicy.Name}} status={{.State.Status}}'
echo "== pm2"; pm2 ls; python3 -c 'import json;print("salvos para o boot:",[a.get("name") for a in json.load(open("/root/.pm2/dump.pm2"))])'; stat -c 'lista salva em %y' /root/.pm2/dump.pm2
echo "== portas"; ss -ltnpH | awk '{print $4, $6}' | sed -E 's/,pid=[0-9]+,fd=[0-9]+//g'
echo "== respostas antes"; for u in https://nexo.genezi.com.br/login https://casaperto.com.br http://127.0.0.1:3003 http://127.0.0.1:3004; do echo "$u $(curl -s -m 15 -o /dev/null -w '%{http_code}' "$u")"; done
echo "== certificados"; certbot certificates 2>/dev/null | grep -E 'Certificate Name|Expiry'
echo "== acesso ssh"; sshd -T | grep -E '^(permitrootlogin|passwordauthentication) '
echo "== disco e memoria"; df -h / /boot | cat; free -h
}
```

O que decidir com a saída: o que **não** voltaria sozinho depois do reinício (serviço sem `boot=enabled`, container sem política de reinício, processo pm2 fora da lista salva), disputa das portas 80/443 entre o Nginx do sistema e o do painel, e se há pacote do Docker, do kernel ou do SSH na lista.

### Resultado da etapa 1 (2026-12-03, rodada pelo dono)

- Ubuntu 26.04.1, no ar há 6 semanas; kernel novo já instalado, só falta reiniciar. 25 pacotes a atualizar; Docker, containerd, Node, PostgreSQL do host e outros ficam **retidos** pelo `apt-get upgrade` (não mexer nesta janela); 8 adiados pelo Ubuntu.
- Ligam sozinhos: docker, containerd, icontainer, ssh.socket, cron, redis-server, pm2-root, ufw, certbot.timer. Nginx e PostgreSQL do host desligados (sem disputa de porta com o painel).
- Containers do Nexo, casaperto-postgres e o Nginx do painel têm política de reinício. **`casaperto-redis` está parado, com `restart=always`**: tentaria subir no reinício; conferir se disputa a porta 6379 com o Redis do sistema.
- pm2: casaperto-api e app-do-fezao online e na lista salva (de 2026-11-21).
- Antes: Nexo 200, casaperto.com.br 200, porta 3003 404, porta 3004 200. Certificados válidos (casaperto até 2027-03-03, Nexo até 2027-02-23). SSH só por chave. Disco 48%.
- **`sentinelx-cloud-core.service` em execução** e ausente do levantamento de 2026-11-25: o dono precisa confirmar se foi instalado por ele.

## Etapa 2: conferir pendências (só leitura)

```bash
{
echo "== redis parado"; docker inspect casaperto-redis -f 'portas={{json .HostConfig.PortBindings}} rede={{.HostConfig.NetworkMode}} criado={{.Created}} parou={{.State.FinishedAt}} saida={{.State.ExitCode}}'
echo "== servicos no boot"; for s in fail2ban telegram-bot-control sentinelx-cloud-core watchdog qemu-guest-agent; do printf '%-22s boot=%s
' "$s" "$(systemctl is-enabled "$s" 2>/dev/null)"; done
echo "== sentinelx"; systemctl show sentinelx-cloud-core -p Description -p User -p FragmentPath -p ActiveEnterTimestamp; stat -c 'unidade criada ou alterada em %y' "$(systemctl show sentinelx-cloud-core -p FragmentPath --value)"
echo "== pm2 salvo x rodando"; pm2 jlist 2>/dev/null | python3 -c 'import json,sys; r=sys.stdin.read(); r=r[r.index("[{"):]; salvo={a["name"]:(a["pm_exec_path"],a["pm_cwd"]) for a in json.load(open("/root/.pm2/dump.pm2"))}; [print(a["name"], "igual" if salvo.get(a["name"])==(a["pm2_env"]["pm_exec_path"],a["pm2_env"]["pm_cwd"]) else "DIFERENTE", a["pm2_env"]["pm_exec_path"]) for a in json.loads(r)]'
echo "== atualizacoes de seguranca"; apt list --upgradable 2>/dev/null | grep -i -- '-security' | cut -d/ -f1 | tr '
' ' '; echo
}
```

### Resultado da etapa 2 (2026-12-03)

- `casaperto-redis`: parado desde 2026-11-01, publica 127.0.0.1:6379 e tem `restart=always`; disputaria a porta com o Redis do sistema no reinício. Corrigir com `docker update --restart=no`.
- Ligam sozinhos: fail2ban, telegram-bot-control, sentinelx-cloud-core, watchdog. O sentinelx (usuário `sentinelx`, instalado em 2026-12-02) foi confirmado pelo dono como instalação dele.
- pm2: lista salva igual ao que está rodando.
- Única atualização de segurança pendente: `libtiff6`, que o `apt-get upgrade` retém; instalar com `apt-get install --only-upgrade libtiff6`, conferindo antes o que ele traria junto.

## Etapa 3: não deixar o Redis antigo religar, e backups novos

```bash
docker update --restart=no casaperto-redis && docker inspect casaperto-redis -f 'restart={{.HostConfig.RestartPolicy.Name}} status={{.State.Status}}' && systemctl is-active redis-server
```

Volta, só em caso de problema:

```bash
docker update --restart=always casaperto-redis
```

```bash
bash /opt/nexo/backup-nexo.sh; /opt/scripts/backup-casaperto-postgres.sh; echo "saida casaperto: $?"; ls -lht /opt/backups/nexo/*.dump | head -2; ls -lht /opt/backups/postgres | head -4; date
```

### Resultado da etapa 3 (2026-12-03)

- `casaperto-redis` ficou com `restart=no`; Redis do sistema ativo.
- Backups `nexo-20261203-184027.dump` e `casaperto-20261203-184028.sql.gz` copiados para o computador do dono (pasta fora do projeto).
- **Parado aqui por decisão do dono:** conferir snapshot e console no painel do provedor fica para o final. Antes de retomar, refazer os backups e repetir a etapa 1.

## Etapas seguintes (blocos escritos depois da inspeção)

2. Corrigir o que não voltaria sozinho.
3. Backups novos dos bancos (Nexo e casaperto) e cópia para fora da VPS (para o computador do dono, enquanto não houver R2).
4. Snapshot da VPS no painel do provedor e conferência de que o console de emergência do painel abre. **É a volta de verdade para o sistema operacional**; sem snapshot, decidir se segue.
5. Aplicar as atualizações mantendo os arquivos de configuração atuais, sem `dist-upgrade`, e conferir o SSH numa **segunda** janela antes de fechar a primeira.
6. Reiniciar.
7. Conferir: kernel novo, serviços, containers, pm2, as mesmas respostas da etapa 1, tarefa `drain`, certificados, backup novo do Nexo.

## Volta

- Um serviço não subiu: ligar só ele e investigar; o resto continua no ar.
- Sistema não volta ou não há SSH: console de emergência do provedor; escolher o kernel anterior no menu de partida; em último caso, restaurar o snapshot (perde o que foi gravado depois dele, por isso os backups da etapa 3).
