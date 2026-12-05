# Melhorias do teste completo do dono (pedidos de 2026-12-05)

Estado: decisões tomadas em 2026-12-05; lote 1 construído e verificado localmente em 2026-12-05, sem commit nem publicação (falta testar na produção o aviso no celular de uma conta de cliente). Origem: teste do fluxo inteiro em produção (0.14.0) com um cliente de teste.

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
Excluir lembrete, reunião, melhoria, número de indicador, página e botão de link, cobrança e contrato, com confirmação e registro na auditoria. Regra para registros com dinheiro ou assinatura: decisão do dono.

### Lote 3: simplificar telas
1. Conteúdo: no material, só formato, canal e legenda (saem chamada para ação, hashtags e briefing); no planejamento, só título e responsável (saem pilar, objetivo, descrição e notas internas). Nada já gravado é apagado.
2. Indicadores: "Atualizar" um número, guardando o histórico, e publicar para o cliente.
3. Reunião: campo para links de materiais (documento, PDF), além do link da chamada.
4. Central de links: manter ou retirar do menu (decisão do dono).

### Lote 4: organização
1. Varredura de todas as listas: busca, paginação e escolha entre lista e grade onde fizer sentido.
2. Filtro por período (mês, semana ou datas) nos indicadores, para agência e cliente, e nas outras telas com data.

### Lote 5: assinatura de contrato
Assinatura pelo cliente com validade no Brasil e cadastro da assinatura da pessoa. Depende de decisão e de pesquisa antes da construção. Contratos hoje são links externos e o envio de arquivos está desligado em produção; uma imagem de assinatura, sozinha, não garante validade. A validade jurídica deve ser confirmada com um advogado.

## Critérios verificáveis
Cada lote ganha os seus antes da construção.
