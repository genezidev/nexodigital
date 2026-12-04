# Lembretes automáticos restantes (fase 4)

Estado: construída em 2026-12-03; publicada na 0.13.0 em 2026-12-04. Origem: spec 0005, P5. Regras aprovadas pelo dono em 2026-12-03 ("Sim, construir").

## O que a entrega faz

Na tarefa diária (08:00), cria avisos no sino para pendências paradas.

| Lembrete | Condição | Quando | Quem recebe |
|---|---|---|---|
| Aprovação parada (cliente) | peça compartilhada aguardando aprovação, ou roteiro sem peça ligada aguardando aprovação | 2 dias parada; repete a cada 3 dias, até 3 vezes | quem aprova no cliente |
| Aprovação parada (agência) | a mesma | 5 dias parada; mesma repetição | ADMIN e equipe atribuída |
| Gravação pendente | roteiro "aguardando gravação" sem gravação enviada | 3 dias; mesma repetição | dono e colaborador |
| Reunião amanhã | reunião agendada e compartilhada | na véspera, uma vez | pessoas do cliente e agência |
| Ciclo perto do fim | ciclo aberto com publicadas que contam abaixo da cota | faltando 5 dias ou menos, uma vez | só a agência |

Dias contados no fuso do cliente. E-mail: entram no resumo diário (respeitando a preferência). Celular: quem ativou o push recebe.

## Critérios verificáveis

- Antes do prazo não avisa; no prazo avisa só quem a tabela diz; repetir a tarefa no mesmo dia não duplica; no máximo 3 por item e por público.
- Resolver a pendência (aprovar, pedir ajuste, enviar gravação) para os avisos; voltar a ficar pendente recomeça a contagem.
- Peça interna, cliente suspenso ou arquivado, reunião interna ou cancelada, ciclo encerrado ou com a cota cumprida não avisam.
- Colaborador sem permissão de aprovar não recebe aprovação parada; nenhum aviso cruza clientes.
- A pessoa do cliente não lê nem altera o controle de repetição (RLS).
- Falha nesta etapa não impede cobrança, resumo e envio.

## Limites

- Pendências anteriores à publicação usam a última alteração do item como início; o primeiro disparo pode avisar sobre itens antigos (avisado ao dono).
- Roteiro apenas "enviado" (antes de "aguardando gravação") não gera lembrete: o cliente ainda não pode enviar a gravação.
- Horário fixo (o da tarefa diária); prazos fixos, sem tela de ajuste.
