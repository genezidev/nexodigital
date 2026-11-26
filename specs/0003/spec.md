# Terceira entrega: ajustes após o teste do dono e sino de notificações (fase 2.5)

Origem: teste das telas pelo dono em 2026-11-25, com os três perfis (admin, dono do cliente, colaborador) em `nexo.genezi.com.br`. Todas as telas abriram e funcionaram. Estas são as observações dele, conferidas contra o código. Roadmap oficial: `contexto/ESPECIFICACAO-MESTRE.md`, seção 11 (esta entrega fica entre a fase 2 e a fase 3; o sino antecipa a parte de notificações da fase 4).

## Observações conferidas

| # | Observação do dono | O que o código mostra | Tratamento |
|---|---|---|---|
| 1 | "Painel" aparece três vezes na tela inicial | Verdade: item do menu, migalha (`Painel`) e título (`Painel`) | Ajuste pequeno (lote 1) |
| 2 | Não consegue excluir cliente | Verdade: o cliente tem selo de status, mas nenhuma ação de arquivar ou excluir | Decisão do dono (abaixo) e lote 1 |
| 3 | Não vê excluir/encerrar em plano e ciclo | Parcial: "Desativar plano", "Encerrar assinatura" e "Encerrar ciclo" **existem**, mas são botões discretos e só aparecem em certos estados; não há exclusão | Tornar visível (menu "Ações") e decidir exclusão (abaixo) |
| 4 | Ninguém consegue trocar o próprio nome | Verdade, por desenho da fase 1: o perfil diz para falar com o administrador | Permitir trocar o próprio nome (lote 1); e-mail continua só pela agência |
| 5 | Colaborador vê o valor do plano | Verdade: `/portal/plan` mostra "Valor mensal" a todo o portal | **Falha de privacidade**: ocultar do colaborador no servidor, não só na tela (lote 1, primeira) |
| 6 | Falta sino de notificações (admin, equipe e cliente) | Não existe; está no roadmap na fase 4 | Antecipar versão mínima dentro do app (lote 2) |
| 7 | Logo, favicon e três telas de referência de login (claro, escuro, mobile) | Não recebido ainda | Pastas criadas; aplicar no lote 1 quando chegarem |

## Lote 1: ajustes (pequenos, em uma entrega)

- **Visibilidade do valor (#5):** o valor mensal e qualquer dado financeiro saem do DTO do portal para `CLIENT_COLLABORATOR`; só `CLIENT_OWNER` e a agência recebem. Teste: o campo não existe na resposta de API do colaborador (não só oculto na tela). A regra vale para o financeiro da fase 3.
- **Nome próprio (#4):** `PATCH /api/me/profile` com nome (2 a 120 caracteres, sem controle), auditoria `user.name_changed`, mesmo limite de mutação das demais rotas; e-mail e papel continuam fora do alcance da própria pessoa. Texto do perfil atualizado.
- **"Painel" (#1):** a página inicial passa a ter título "Visão geral" e sem migalha repetida; as demais mantêm a migalha.
- **Arquivar e excluir (#2, #3):** por padrão **arquivar/inativar** (reversível, com confirmação e auditoria), nunca apagar histórico. Exclusão definitiva só para registro **sem nenhum dado vinculado** (cliente de teste, plano nunca usado, ciclo vazio), só ADMIN, com confirmação digitando o nome, e registrada na auditoria. Os botões passam a aparecer num menu "Ações" visível em cada linha.
- **Marca (#7):** logo, favicon, tela de login nos temas claro e escuro e no celular, a partir das imagens do dono; `design/DESIGN.md` atualizado.

Critérios: colaborador não recebe o valor (teste HTTP); qualquer perfil troca o próprio nome e vê o novo nome após recarregar; cliente arquivado some das listas ativas e pode ser reativado; exclusão definitiva é recusada se houver dados; login e favicon conferem com as imagens; `python scripts/verificar.py --executar` passa.

## Lote 2: sino de notificações no app (#6)

- Tabela `notifications` por pessoa (tipo, cliente, entidade, texto curto, `read_at`), com RLS por cliente e por destinatário. Quem lê, só as próprias.
- Eventos iniciais (os que já existem na fase 2): peça enviada para aprovação, aprovação ou pedido de ajuste, roteiro enviado ao cliente, gravação recebida ou pedido de regravação, convite aceito, ciclo perto do fim.
- Destinatários por papel: admin e STAFF atribuído (o que depende deles), dono e colaborador com permissão (o que depende do cliente). Sem mostrar ao cliente nada interno.
- Tela: sino com contador no cabeçalho, lista com "marcar como lida" e "marcar todas", link para o item.
- Fora desta entrega: e-mail por evento (o Resend já está pronto; fica para depois, com preferências por pessoa), notificação push, mensagens entre pessoas.
- Critérios: cada evento cria a notificação certa para as pessoas certas e nenhuma para quem não deve; colaborador sem `content:approve` não é avisado de pedido de aprovação; cliente A nunca vê notificação do cliente B (teste de isolamento); contador zera ao marcar como lida.

## Ordem proposta

1. **Lote 1** (começando pela visibilidade do valor), em uma entrega com `verificar.py` completo.
2. **Lote 2** (sino).
3. **Fase 3** (contratos, relatórios e financeiro): vem depois porque os eventos de cobrança e vencimento usam o sino, e porque o ocultamento por papel já estará resolvido antes de entrar dado financeiro de verdade.
4. Backup fora da VPS e revisão independente: antes do uso real, e podem rodar em paralelo com qualquer lote.

## Decisões pendentes do dono

1. **Excluir:** confirma "arquivar por padrão e exclusão definitiva só de registro sem dados, só ADMIN"? A alternativa, apagar tudo de um cliente com histórico, conflita com a auditoria imutável e com o plano de LGPD da fase 5.
2. **Ordem:** confirma lote 1, lote 2 e só então a fase 3?
3. **Colaborador:** além do valor do plano, há mais algo que ele não deve ver (por exemplo, contrato e cobranças, quando existirem)? Assumo que sim: tudo financeiro fica só com o dono e a agência.
