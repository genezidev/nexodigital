# Roadmap do Nexo Digital

<!-- BARRA:INICIO (gerado por scripts/atualizar-roadmap.py; não edite à mão) -->

**Andamento do projeto: 97% feito · 3% falta** (101 de 104 itens)

`█████████████████████████████░` 97%

| Etapa | Feito | Andamento |
|---|---|---|
| Fase 0: inspeção, arquitetura, setup e documentação | 5/5 | `██████████` 100% |
| Fase 1: login, empresas, layout, clientes e convites (2026-11-24) | 5/5 | `██████████` 100% |
| Fase 2: planos, ciclos, conteúdos, aprovação, roteiros e arquivos (2026-11-24 e 25) | 7/7 | `██████████` 100% |
| Publicação e infraestrutura | 7/7 | `██████████` 100% |
| Fase 2.5: ajustes depois do teste do dono (2026-11-26) | 2/2 | `██████████` 100% |
| Fase 3: financeiro, contratos e relatórios (2026-11-26 e 27) | 5/5 | `██████████` 100% |
| Fase 4: indicadores, links, melhorias, reuniões, painéis e e-mail (2026-11-26 a 12-01) | 10/10 | `██████████` 100% |
| Fase 4.5: ajustes do teste do dono (pedidos de 2026-12-01, em andamento) | 24/26 | `█████████░` 92% |
| Fase 4.6: melhorias do teste completo (pedidos de 2026-12-05, spec 0011) | 16/16 | `██████████` 100% |
| Fase 4.7: melhorias pedidas em 2026-12-21 (spec 0012; antes dos lotes 4 e 5 da 4.6) | 13/13 | `██████████` 100% |
| Fase 5: segurança final, testes críticos, backups e acesso piloto | 7/8 | `█████████░` 88% |

<!-- BARRA:FIM -->

Como ler: cada item marcado `[x]` tem prova no handoff (`contexto/HANDOFF.md`) ou na nota da versão (`releases/`). O percentual conta só os itens das fases e da infraestrutura (o backlog no fim não entra na conta). Peso igual para cada item: é uma medida de andamento, não de esforço. Para atualizar: marque o item e rode `python scripts/atualizar-roadmap.py`.

Fonte das fases: `contexto/ESPECIFICACAO-MESTRE.md`, seção 11.

## Fase 0: inspeção, arquitetura, setup e documentação

- [x] Especificação mestre e decisões registradas (`contexto/DECISOES.md`, de D-0001 em diante)
- [x] Ambiente local reproduzível (Next.js, React, Prisma, Postgres em Docker, versões fixas e lockfile)
- [x] Arquitetura: banco com isolamento por cliente (RLS), Better Auth, papel de banco sem privilégio
- [x] Design system e tokens (`design/DESIGN.md`)
- [x] Verificação automática única (`python scripts/verificar.py --executar`): lint, tipos, unitários, integração, HTTP, build e e2e

## Fase 1: login, empresas, layout, clientes e convites (2026-11-24)

- [x] Login só por convite (sem cadastro público), recuperação de senha, bloqueio e sessão
- [x] Isolamento entre clientes provado (admin cria dois clientes; cada pessoa só vê o próprio)
- [x] Telas de agência (admin) e de cliente (portal), clientes, convites e equipe
- [x] Auditoria imutável das ações
- [x] Revisão independente de segurança da fase 1 e duas rodadas de correção

## Fase 2: planos, ciclos, conteúdos, aprovação, roteiros e arquivos (2026-11-24 e 25)

- [x] Planos com versões, assinaturas e ciclos mensais com cota e progresso
- [x] Conteúdos com versões e aprovação por versão (sem aprovação tácita)
- [x] Roteiros e gravações do cliente (envio, revisão, pedido de regravação)
- [x] Mídia por link externo (D-0025) e dono do cliente convida a própria equipe (D-0026)
- [x] Armazenamento privado de arquivos (desligado em produção por decisão, mídia por link)
- [x] Revisão independente de segurança da fase 2 e correções
- [x] Varreduras de segurança (Gitleaks, Trivy, Semgrep) e e-mail transacional pelo Resend

## Publicação e infraestrutura

- [x] VPS: imagem Docker, compose, Nginx, segredos fora do Git, runbook
- [x] HTTPS no ar em `nexo.genezi.com.br` e primeiro acesso do dono (2026-11-25)
- [x] Backup diário do banco com restauração testada (2026-11-26)
- [x] Publicações com backup antes e volta marcada: 0.2.0, 0.3.0, 0.4.0, 0.5.0, 0.6.0, 0.7.0, 0.7.1, 0.8.0, 0.9.0, 0.10.0, 0.11.0, 0.12.0, 0.13.0, 0.14.0, 0.15.0, 0.16.0, 0.17.0, 0.18.0, 0.19.0, 0.20.0, 0.21.0, 0.22.0, 0.23.0 e 0.24.0
- [x] Cópia do backup fora da VPS no Cloudflare R2: envio diário, conferência byte a byte e restauração testada (2026-12-23)
- [x] Cabeçalho Content-Security-Policy (publicado na 0.22.0 em 2026-12-23; sem nonce, que não combina com a forma como as páginas são montadas)
- [x] Monitoramento de espaço, erros e disponibilidade (spec 0010, instalado na VPS em 2026-12-23; disco, memória e carga seguem nos scripts do dono; queda da máquina inteira ainda depende de um vigia externo)

## Fase 2.5: ajustes depois do teste do dono (2026-11-26)

- [x] Lote 1: valor do plano oculto do colaborador, nome editável, ações do cliente e marca (0.3.0)
- [x] Lote 2: sino de notificações (0.4.0)

## Fase 3: financeiro, contratos e relatórios (2026-11-26 e 27)

- [x] Cobranças e pagamentos (parcial e total, estorno, histórico imutável), PIX e recibo
- [x] Contratos com versões e compartilhamento com o dono do cliente
- [x] Relatórios mensais com rascunho e publicação
- [x] Painel financeiro da agência e concessão de leitura ao STAFF
- [x] Publicada em produção (0.5.0)

## Fase 4: indicadores, links, melhorias, reuniões, painéis e e-mail (2026-11-26 a 12-01)

- [x] Avisos por e-mail, resumo diário, lembretes de cobrança e agendador (0.6.0 em produção)
- [x] Indicadores com fonte, importação de CSV, revisão, publicação e comparação válida (0.6.0 em produção)
- [x] Central de links (em produção na 0.7.0)
- [x] Melhorias com benefício esperado e observado separados (em produção na 0.7.0)
- [x] Reuniões com ata, decisões e tarefas por lado (em produção na 0.7.0)
- [x] Painéis do cliente e da agência (em produção na 0.7.0)
- [x] Versão 0.7.0 preparada: imagem sem achados, teste de subida em banco descartável, nota da versão
- [x] Publicar a 0.7.0 em produção (2026-12-01; falta só o dono conferir as telas no navegador)
- [x] Lembretes restantes do agendador: aprovação parada, gravação pendente, reunião amanhã, ciclo perto do fim (construídos em 2026-12-03, spec 0008; publicados na 0.13.0)
- [x] Publicar os lembretes automáticos (0.13.0), em produção desde 2026-12-04; disparo das 08:00 conferido em 2026-12-05 (200, sem erros)

## Fase 4.5: ajustes do teste do dono (pedidos de 2026-12-01, em andamento)

Lote A, correções de uso (sem decisão pendente):
- [x] Menu lateral com rolagem no admin e no portal (em produção na 0.7.1)
- [x] Seletor de cliente com busca por nome, que abre o cliente ao escolher (sem botão "Abrir") e lembra o cliente ao trocar de aba e ao recarregar (em produção na 0.7.1)
- [ ] Indicadores: confirmar com o dono se o problema acabou (o seletor sem "Abrir" e um aviso de "números em rascunho" já foram entregues; falta ele testar)
- [x] Responsável do conteúdo funcionando: o administrador e a equipe atribuída aparecem na lista, com explicação na tela (em produção na 0.7.1)
- [x] Roteiro simplificado: título e link do Google Drive (em produção na 0.7.1; 1 migration pequena)

Lote B, menus:
- [x] Menu da agência reorganizado em grupos com submenus (em produção na 0.7.1)
- [x] Menu do portal do cliente reorganizado em grupos com submenus (em produção na 0.7.1)
- [x] Publicar a 0.7.1 com os lotes A e B (2026-12-02; falta só o dono conferir as telas no navegador)

Lote C, exclusão e edição (mexe em dados; backup antes e confirmação forte):
- [x] Excluir cliente definitivamente, com tudo que está ligado a ele (confirmação digitando o nome) (em produção na 0.8.0)
- [x] Excluir plano definitivamente, com tudo que está ligado a ele (em produção na 0.8.0)
- [x] Editar plano (em produção na 0.8.0)
- [x] Duplicar plano (em produção na 0.8.0)
- [x] Excluir assinatura (além de pausar e encerrar) (em produção na 0.8.0)
- [x] Publicar a 0.8.0 com o lote C (2026-12-02; o dono excluiu o cliente de teste em produção)

Lote D, suporte ao cliente:
- [x] Suporte ao acesso do cliente e da equipe dele: redefinir senha, enviar link por e-mail e entrar na área do cliente para ver o que ele vê (a senha atual não pode ser exibida: fica guardada embaralhada) (em produção na 0.9.0)
- [x] Publicar a 0.9.0 com o lote D (2026-12-02; suporte testado pelo dono)
- [x] Cliente real em produção: cliente de teste excluído e acesso liberado ao cliente real (confirmado pelo dono em 2026-12-02; os dados do cliente real são verdadeiros e foram mantidos)

Lote E, recursos novos:
- [x] Aba "Meus posts" do cliente com prévia de cada postagem e link para o Instagram (em produção na 0.11.0)
- [x] Atalho "Registrar post já publicado" para os posts anteriores ao portal, marcado como registro sem aprovação (em produção na 0.11.0)
- [x] Publicar a 0.11.0 com "Meus posts" e o atalho (2026-12-03)
- [x] Opção "Remover registro" para corrigir um post registrado por engano (em produção na 0.12.0)
- [x] Publicar a 0.12.0 com "Remover registro" (2026-12-03)
- [ ] Aplicar as atualizações pendentes do sistema da VPS e reiniciar: adiado em 2026-12-03 e **retomado em 2026-12-23**. Já feito: inspeção, Redis antigo do casaperto sem religar sozinho, backups copiados para o computador do dono. Falta: ver no painel do provedor se há snapshot e console de emergência, atualizar e reiniciar (`docs/atualizar-vps.md`) Em 2026-12-23 o dono deixou para depois: não havia atualização de segurança pendente.
- [x] Notificações agendadas pela agência para lembrar o cliente de tarefas, com aviso no celular (em produção na 0.10.0; falta testar num celular de verdade)
- [x] PWA: cartão para instalar o aplicativo, com o passo a passo para iPhone (em produção na 0.10.0; falta testar num celular de verdade)
- [x] Publicar a 0.10.0 com o aplicativo instalável e os lembretes (2026-12-03)

## Fase 4.6: melhorias do teste completo (pedidos de 2026-12-05, spec 0011)

Lote 1, erros:
- [x] Cliente aprova ou pede ajuste no roteiro pelo portal (publicado na 0.15.0 em 2026-12-05)
- [x] Melhoria compartilhada aparece para o cliente (publicado na 0.15.0 em 2026-12-05)
- [x] Situação do conteúdo clara (publicado, analisado e o que está atrasado) (publicado na 0.15.0 em 2026-12-05)
- [x] Excluir plano desativado e versão anterior (publicado na 0.15.0 em 2026-12-05)
- [x] Lembretes: conferir a entrega, botão "Enviar agora" e registro de quem recebeu e abriu (entrega conferida: chegou ao sino e foi aberto; o cliente não tinha aparelho inscrito; publicado na 0.15.0 em 2026-12-05; falta testar o aviso no celular do cliente)

Lote 2, excluir:
- [x] Excluir lembrete, reunião e melhoria (construído e verificado em 2026-12-12; publicado na 0.16.0 em 2026-12-21)
- [x] Excluir números de indicadores e páginas e botões de link (construído e verificado em 2026-12-12; publicado na 0.16.0 em 2026-12-21)
- [x] Excluir cobrança e contrato (digitando EXCLUIR quando há pagamento ou envio; construído e verificado em 2026-12-12; publicado na 0.16.0 em 2026-12-21)

Lote 3, simplificar:
- [x] Cadastro de conteúdo só com o necessário (título, responsável, formato, canal e legenda) (construído e verificado em 2026-12-21; publicado na 0.17.0 em 2026-12-21)
- [x] Indicadores: atualizar um número guardando o histórico (construído e verificado em 2026-12-21; publicado na 0.17.0 em 2026-12-21)
- [x] Reunião com links de materiais (construído e verificado em 2026-12-21; publicado na 0.17.0 em 2026-12-21)
- [x] Central de links: saiu do menu da agência e do portal (dados guardados) (construído e verificado em 2026-12-21; publicado na 0.17.0 em 2026-12-21)

Lote 4, organização:
- [x] Varredura das listas: busca, paginação e visão em lista ou grade (publicado na 0.21.0, 2026-12-22)
- [x] Filtro por período nos indicadores (agência e cliente) e nas telas com data (publicado na 0.21.0, 2026-12-22)

Lote 5, assinatura:
- [x] Assinatura de contrato pelo cliente: manual pela Autentique com o campo "Link de assinatura" (decidido pelo dono em 2026-12-22; integração fica para quando o volume pedir)
- [x] Cadastro da assinatura da pessoa: feito na própria Autentique, não precisa no Nexo (2026-12-22)

## Fase 4.7: melhorias pedidas em 2026-12-21 (spec 0012; antes dos lotes 4 e 5 da 4.6)

Entrega A, ciclo pela mensalidade (urgente: hoje não dá para planejar janeiro no ciclo de dezembro):
- [x] Ciclo acompanha o período da mensalidade (ex.: 10/12 a 09/01), com ajuste do período dos ciclos que já existem (construído e testado em 2026-12-22; publicado na 0.18.0 em 2026-12-22)
- [x] Conteúdos vistos por ciclo, lembrando o ciclo escolhido (construído e testado em 2026-12-22; publicado na 0.18.0 em 2026-12-22)
- [x] Melhorias organizadas por ciclo (construído e testado em 2026-12-22; publicado na 0.18.0 em 2026-12-22)

Entrega B, excluir e aprovar por prazo:
- [x] Excluir conteúdo (também o registro de post já publicado) (publicado na 0.19.0 em 2026-12-22)
- [x] Excluir roteiro (publicado na 0.19.0 em 2026-12-22)
- [x] Administrador aprova quando o cliente passa do prazo de 3 dias, inclusive os que já estão parados, com o registro de que foi por prazo (publicado na 0.19.0 em 2026-12-22)

Entrega C, Meus posts:
- [x] Selo de bônus no que entra por "Registrar post já publicado", inclusive nos já registrados (publicado na 0.19.0 em 2026-12-22)
- [x] Filtros (no pacote ou bônus, ciclo, formato, busca) (publicado na 0.19.0 em 2026-12-22)
- [x] Visão em lista (padrão) ou em cards, com prévia em janela (pop-up) (publicado na 0.19.0 em 2026-12-22)
- [x] Meus posts no painel da agência, escolhendo o cliente (publicado na 0.19.0 em 2026-12-22)

Entrega D, banco de ideias:
- [x] Cadastro de referências por link, pela agência, pelo responsável e pelo colaborador do cliente, com formato e ciclo (publicado na 0.20.0, 2026-12-22)
- [x] Prévia em pop-up, filtros e marcar como usada (sem repetir link) (publicado na 0.20.0, 2026-12-22)
- [x] Lista compacta, pedida pelo dono (publicado na 0.23.0 e aprovado por ele em 2026-12-23)

## Fase 5: segurança final, testes críticos, backups e acesso piloto

- [ ] Revisão independente de segurança final (adiada pelo dono; confirmado em 2026-12-23)
- [x] MFA para o administrador (construído em 2026-12-04, spec 0009; publicado na 0.14.0 no mesmo dia)
- [x] Publicar o segundo fator (0.14.0) e ativar na conta do dono (publicado em 2026-12-04; ativado pelo dono em 2026-12-23)
- [x] LGPD: aviso de privacidade, prazos de guarda e cópia dos próprios dados (publicado na 0.24.0 em 2026-12-23; excluir uma pessoa só continua manual; texto sem revisão de advogado)
- [x] Limpeza da VPS: removidas imagens e pacotes antigos (0.2.0 a 0.14.0) em 2026-12-21; disco em 24%
- [x] Cadastro do primeiro cliente real (logo, plano, contrato anexado manualmente pelo gestor) (confirmado pelo dono em 2026-12-21)
- [x] Acesso piloto autorizado com o primeiro cliente (confirmado pelo dono em 2026-12-21)
- [x] Revisão visual das telas por uma pessoa em celular e computador (confirmado pelo dono em 2026-12-21)

## Conferências do dono (fora da conta do percentual)

- Ler a página `/privacidade` e testar "Baixar meus dados" no perfil (0.24.0)
- Confirmar que a mensagem de teste do monitor chegou no Telegram
- Conferir no Cloudflare se o primeiro envio automático do backup apareceu (roda às 03:55)
- Testar o aviso no celular e a instalação do aplicativo num aparelho de verdade
- Decidir se apaga o token antigo do R2, que dá acesso a todos os buckets (conferir antes se outro sistema usa)

## Backlog (fora da conta do percentual)

- O cliente concluir as próprias tarefas das reuniões (hoje só a agência conclui)
- Convite de reunião por e-mail e calendário externo
- Cobrança "a vencer" no painel da agência
- Painel da agência por consulta agregada se passar de 50 clientes
- Participantes de reunião como contas, não só nomes
- Menu do sino aberto tem falhas de acessibilidade anteriores (estrutura de lista dentro do menu; achado em 2026-12-03)
- Pedido 14 da lista de 2026-12-01 chegou em branco: aguardando o dono
- Excluir os dados de uma só pessoa pela tela (hoje é manual; LGPD, spec 0013)
- Revisão do aviso de privacidade por advogado
- Importar CSV real do Instagram (dispensado pelo dono em 2026-12-23: vai usar outra estratégia)
- Cloudflare na frente do site (proxy) com HTTPS ponta a ponta (dono não quer agora, 2026-12-23)
