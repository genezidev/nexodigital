# Melhorias do teste completo do dono (pedidos de 2026-12-05)

Estado: decisões tomadas em 2026-12-05; lote 1 publicado na 0.15.0 em 2026-12-05; falta o dono conferir na tela e testar o aviso no celular de uma conta de cliente. Origem: teste do fluxo inteiro em produção (0.14.0) com um cliente de teste.

## Causas conferidas

| Pedido | O que acontece hoje |
|---|---|
| Melhoria compartilhada não aparece no portal | O cliente só vê melhoria **concluída e compartilhada** (regra no banco). A do teste estava "Planejada" e o painel deixou compartilhar sem avisar |
| Cliente não consegue aprovar o roteiro | Não existe aprovação do texto do roteiro. "Aguardando aprovação" se refere ao vídeo, aprovado pelo conteúdo ligado |
| "Analisado" não parece publicado | "Analisado" só vem depois de "Publicado", mas a etiqueta não diz isso |
| "Aprovado" com "Atrasado" | A data prevista passou e a peça não foi marcada como publicada; a etiqueta não diz o que está atrasado |
| Plano desativado sem "Excluir" | A linha de versão anterior só oferece "Editar" |
| Lembrete não chegou | Conferido na VPS: foi para o sino do responsável do cliente e foi aberto; a conta do cliente não tinha aparelho inscrito, só as do administrador |

## Decisões do dono (2026-12-05)

- Assinatura de contrato: decidir depois (lote 5).
- Central de links: tirar do menu da agência e do portal; os dados ficam guardados.
- Excluir cobrança com pagamento ou contrato já enviado: pode, com confirmação digitada, registro na auditoria e cópia temporária.
- Começar o lote 1.

## Lote 1: regras e critérios

- Roteiro enviado: quem pode aprovar conteúdo no cliente (responsável, ou colaborador com essa permissão) aprova ou pede ajuste com texto de pelo menos 10 caracteres. Aprovar libera a gravação. Pedir ajuste deixa o roteiro aguardando a agência, que pode voltar para rascunho, corrigir e enviar de novo (a decisão anterior some).
- Vídeo aguardando aprovação sem conteúdo ligado: aprovar finaliza; pedir ajuste volta para edição. Com conteúdo ligado, o portal leva à aprovação do conteúdo.
- A agência nunca aprova pelo cliente; continua podendo liberar a gravação sem a aprovação, com o botão dizendo isso.
- Melhoria compartilhada aparece no portal em qualquer situação, menos cancelada, com a situação escrita; compartilhar avisa o cliente.
- Conteúdo analisado mostra também "Publicado"; aprovado ou agendado com data vencida mostra "Publicação atrasada".
- Plano desativado e versão anterior ganham "Excluir", com a mesma trava dos demais. Numa versão anterior sai **só aquela versão**; se ela tiver assinatura, a exclusão é recusada (apagaria dados de cliente) e a assinatura precisa sair antes. Na versão mais recente continua saindo o plano inteiro.
- Lembrete agendado ganha "Enviar agora" (o que repete continua agendado; não sai duas vezes no mesmo minuto). Sino e celular saem na hora; o e-mail, na tarefa de até 5 minutos. A lista mostra para quantas pessoas foi, quem abriu no sino e o que houve com o aviso de celular; avisa quando ninguém recebeu. "Aviso aceito" quer dizer que o serviço do aparelho recebeu, não que a pessoa viu.

## Entregas, em ordem

### Lote 1: erros (primeiro)
1. Aprovar ou pedir ajuste no roteiro pelo portal, com registro de quem e quando.
2. Melhoria compartilhada aparece para o cliente com a situação dela.
3. Situação do conteúdo clara: "Publicado" continua visível depois de analisado; o atraso diz o que falta.
4. Excluir também plano desativado e versão anterior.
5. Lembrete: investigar a entrega; botão "Enviar agora"; mostrar para quantas pessoas foi e quem abriu no sino. Não é possível provar que a notificação do celular foi exibida.

### Lote 2: excluir
Excluir lembrete, reunião, melhoria, número de indicador, página e botão de link, cobrança e contrato, com confirmação e registro na auditoria. Regra para registros com dinheiro ou assinatura: decisão do dono (2026-12-05): pode excluir, com confirmação digitada, auditoria e cópia temporária.

**Critérios do lote 2 (aprovados pelo dono em 2026-12-11: só o administrador exclui; digitar EXCLUIR só em cobrança com pagamento e contrato enviado ou compartilhado):**
1. Mesmo caminho seguro da exclusão de cliente e plano: quem apaga é o banco (função própria por item; o app continua sem DELETE nessas tabelas); no mesmo comando ele guarda uma cópia por 14 dias, ilegível para o app; só o administrador exclui.
2. Antes de excluir, a tela mostra o que vai junto, com números reais (ensaio que roda a exclusão e desfaz). Cada item só é alcançado no cliente da tela; de outro cliente responde "não encontrado".
3. O que sai junto: lembrete (e os avisos do sino que ele gerou); reunião (decisões e tarefas); melhoria (evidências; arquivos vão para a lixeira do armazenamento); número de indicador (e as correções feitas sobre ele); página de links (botões e contagens de cliques); botão de link (as contagens dele); cobrança (pagamentos, estornos e anotação interna); contrato (versões e arquivos).
4. Cobrança com pagamento e contrato já compartilhado ou enviado exigem **digitar a palavra EXCLUIR**; os demais pedem só um clique de confirmação com a lista do que sai. O número de recibo já emitido nunca volta a ser usado.
5. A auditoria registra que houve exclusão, o tipo e quantas linhas saíram, nunca o título nem o conteúdo.
6. Relatório já publicado não muda por causa da exclusão de um número ou de uma página (conferir se ele guarda o próprio retrato; se não guardar, a exclusão é recusada com aviso).
7. Provas: testes de integração por item (escopo, papel, contagens, cópia, auditoria, recusas), de HTTP (sem sessão, outro site, outro cliente, não administrador), e de navegador para lembrete, cobrança com pagamento e contrato, com acessibilidade; volta do banco ensaiada; verificação completa e publicação como 0.16.0.

### Lote 3: simplificar telas
1. Conteúdo: no material, só formato, canal e legenda (saem chamada para ação, hashtags e briefing); no planejamento, só título e responsável (saem pilar, objetivo, descrição e notas internas). Nada já gravado é apagado.
2. Indicadores: "Atualizar" um número, guardando o histórico, e publicar para o cliente.
3. Reunião: campo para links de materiais (documento, PDF), além do link da chamada.
4. Central de links: manter ou retirar do menu (decisão do dono).

**Critérios do lote 3 (o dono mandou começar em 2026-12-21; detalhes definidos pelo agente, a confirmar no teste):**
1. Conteúdo: criar e planejar pede título, responsável, ciclo, data, formato, canal e cota; o material tem formato, canal e legenda. Chamada para ação, hashtags, briefing, pilar, objetivo, descrição e notas internas saem dos formulários. O que já foi gravado continua no banco, inclusive nas versões novas, e só aparece na tela quando existir.
2. Indicadores: cada número tem "Atualizar", já preenchido. Valor novo no mesmo período vira revisão e o anterior aparece no histórico. Em métrica de um dia só (seguidores), mudar o dia cria um novo ponto. O administrador pode marcar "Publicar para o cliente agora", que publica só aquele número; a equipe não publica.
3. Reunião: até 10 links https de materiais, na criação e na edição. O cliente os vê na reunião compartilhada; reunião realizada e compartilhada não muda.
4. Central de links sai do menu da agência e do portal (decisão de 2026-12-05). Páginas e dados continuam guardados.

### Lote 4: organização
1. Varredura de todas as listas: busca, paginação e escolha entre lista e grade onde fizer sentido.
2. Filtro por período (mês, semana ou datas) nos indicadores, para agência e cliente, e nas outras telas com data.

**Critérios do lote 4 (o dono mandou começar em 2026-12-22; detalhes definidos pelo agente, a confirmar no teste):**
1. Reuniões, relatórios, contratos e lembretes (agência e portal, onde existem): busca sem diferenciar acento, período, 12 por página e lista ou grade. Melhorias: busca, páginas e grade, com o ciclo de antes no lugar do período.
2. Financeiro: busca pela descrição e período pelo vencimento, no banco, mantendo as 20 por página. Auditoria: período.
3. Indicadores (agência e cliente): período; o cartão continua comparando com o período anterior, mesmo fora do filtro, e o CSV baixa o que está filtrado.
4. Período: atalhos de semana e mês, escolha do mês e datas livres, na URL (funciona sem JavaScript); valor inválido é ignorado.
5. O período e a busca nunca mostram nada que a pessoa já não via: filtram o que o serviço (com RLS) devolveu.
6. Fora deste lote, porque já tinham busca ou filtro: conteúdos, roteiros, clientes, Meus posts, banco de ideias, aprovações e calendário.

### Lote 5: assinatura de contrato (decidido em 2026-12-22: manual pela Autentique, sem programação)
Assinatura pelo cliente com validade no Brasil e cadastro da assinatura da pessoa. Depende de decisão e de pesquisa antes da construção. Contratos hoje são links externos e o envio de arquivos está desligado em produção; uma imagem de assinatura, sozinha, não garante validade. A validade jurídica deve ser confirmada com um advogado.

## Critérios verificáveis
Cada lote ganha os seus antes da construção.
