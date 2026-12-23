# Monitoramento do Nexo com aviso no Telegram (fase de infraestrutura)

Estado: aprovada pelo dono em 2026-12-23 (acrescentada a conferência da cópia no R2). Proposta de 2026-12-04. Origem: item "Monitoramento de espaço, erros e disponibilidade" do roadmap.

## O que já existe na VPS (leitura de 2026-12-04, feita pelo dono)

`/opt/scripts/vps-monitor.sh`, a cada 15 minutos, avisa no Telegram: site e API do casaperto, PM2, container parado, disco acima de 80%, memória acima de 85%, carga alta e certificado. Há também resumo diário às 08:00, resumo semanal de atualizações, aviso de reinício e aviso de backup do casaperto.

Para o Nexo falta: o endereço público, o app "unhealthy" (o monitor atual só vê container parado), as tarefas agendadas, o backup do banco e erros nos logs.

## O que a entrega faz

Um script próprio do Nexo (`deploy/monitor-nexo.sh`, instalado em `/opt/nexo`), rodado pelo cron a cada 5 minutos. Os scripts do dono em `/opt/scripts` não são alterados; só se lê o `telegram.env` para enviar.

| Checagem | Avisa quando |
|---|---|
| Site público | `https://nexo.genezi.com.br/login` não responde 200 em 2 checagens seguidas |
| Aplicativo e banco | container do app ou do banco ausente, parado ou não `healthy` em 2 checagens seguidas |
| Tarefa a cada 5 min | sem registro há mais de 15 minutos, ou o último com status diferente de 200 ou com erros |
| Tarefa diária | passou das 08:30 sem a execução do dia, ou ela com status diferente de 200 ou com erros |
| E-mail e notificação | a última execução registrou envio que falhou |
| Backup do banco | o mais novo tem mais de 26 horas ou está vazio |
| Erros do app | 3 ou mais linhas de erro do app nos últimos 10 minutos |
| Certificado do Nexo | vence em menos de 14 dias |

Disco, memória e carga continuam com o `vps-monitor.sh`.

## Regras dos avisos

- Um aviso quando o problema começa, um lembrete a cada 6 horas enquanto durar e um aviso quando voltar ao normal.
- A mensagem começa com "Nexo" e diz o que falhou e desde quando. Não leva dado de cliente, trecho de log, segredo nem endereço de pessoa.
- Se o Telegram não aceitar o envio, a checagem tenta de novo na rodada seguinte.
- Modo de simulação (mostra o resultado sem enviar) e modo de mensagem de teste.

## Critérios verificáveis

- Teste no computador com comandos falsos (curl, docker, relógio): cada linha da tabela dispara e normaliza; sem repetição dentro das 6 horas.
- Tudo normal não envia nada.
- O token do Telegram não aparece em argumento de comando nem em saída.
- Na VPS: simulação sem problema, mensagem de teste recebida no celular do dono e linha no cron.

## Limite

O monitor roda na própria VPS: se a máquina inteira cair ou ficar sem internet, ele não avisa. Para isso é preciso um serviço externo, com conta criada pelo dono; fica para depois desta entrega.

## Publicação e volta

Não precisa de nova versão do app: copiar um arquivo e acrescentar uma linha no cron, em blocos separados. Volta: remover a linha do cron.
