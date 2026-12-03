# Notificações agendadas com push (fase 4.5, lote E, parte 2)

Estado: implementada em 2026-12-02; em produção na 0.10.0 desde 2026-12-03. Prova e limites em `contexto/HANDOFF.md`.

Origem: pedido do dono de 2026-12-01 ("notificações agendadas pela agência para lembrar o cliente de tarefas", "já com push no celular"). Início autorizado em 2026-12-02 ("Sim, começar").

## O que a entrega faz

1. A agência (ADMIN, ou STAFF atribuído ao cliente) cria um **lembrete** para um cliente: título, mensagem curta (opcional), data e hora no fuso do cliente, repetição (uma vez, toda semana, todo mês), quem recebe (todas as pessoas do cliente, ou só o responsável) e para qual tela o aviso leva (início, aprovações, roteiros, calendário, reuniões ou financeiro; financeiro vai só ao responsável). Pode cancelar. Para mudar, cancela e cria outro.
2. Na hora marcada o aviso aparece no **sino**, sai por **e-mail** (se a pessoa não desligou os avisos imediatos) e chega como **push** nos aparelhos em que ela ativou.
3. Cada pessoa **ativa o push em cada aparelho** (início do portal ou Perfil) e pode desativar. Com o push ativo, chegam no aparelho todos os avisos do sino, não só os lembretes.

## Critérios verificáveis

- Lembrete no passado, a mais de um ano, ou de cliente fora do escopo de quem cria é recusado. Pessoa do cliente não cria, não lista e não cancela lembrete (API e RLS).
- Na hora, cada destinatário ativo recebe um aviso; rodar a tarefa de novo não duplica; cliente inativo, pessoa revogada ou bloqueada não recebe.
- Repetição semanal e mensal avança para a próxima data na mesma hora local; o mensal do dia 31 cai no último dia dos meses menores e volta ao 31. Atraso da tarefa não gera uma enxurrada: dispara uma vez e avança para a próxima data futura.
- Endereço de push só é aceito dos serviços conhecidos (Google, Mozilla, Apple, Microsoft), em https: o servidor nunca chama endereço arbitrário vindo do navegador.
- Aparelho deixa de receber ao sair da conta, ao ter as sessões encerradas ou ser bloqueado (a inscrição é ligada à sessão), e quando o serviço responde que a inscrição não existe mais.
- Modo suporte não ativa push em nome da pessoa.
- Sem as chaves VAPID no servidor, o push fica indisponível e o resto funciona.
- Excluir o cliente de forma definitiva continua funcionando com lembretes existentes.

## Limites desta entrega

- O envio acontece na tarefa `drain` (a cada 5 minutos na VPS): o aviso pode chegar até cerca de 5 minutos depois da hora.
- A tela bloqueada mostra o título e, no lembrete, a mensagem escrita pela agência; nos demais avisos, só o título e o nome do cliente.
- Sem modo offline: o service worker não guarda páginas.
- iPhone exige iOS 16.4 ou mais novo e o app instalado na tela de início.
