# Quarta entrega: contratos, relatórios e financeiro (fase 3)

Status: **rascunho para o dono aprovar**. Nada foi construído. Fonte do produto: `contexto/ESPECIFICACAO-MESTRE.md` seções 5.5 (financeiro), 5.6 (relatórios e contratos), 8 (modelo), 9 (segurança) e 11 (fase 3: "PDF privado, cobrança externa, baixa parcial/total e histórico auditável"). Esta spec cobre só a fase 3. Métricas, links, melhorias, reuniões e e-mail por evento são da fase 4.

## Objetivo

A agência registra o que cobra, o que recebeu e o que combinou, e o cliente (só o dono) acompanha o que deve, o que pagou e abre o boleto, sem o sistema emitir boleto nem processar cartão. A agência publica relatórios mensais e guarda contratos com versões. O dinheiro nunca aparece para quem não deve ver, e nada do histórico financeiro se apaga.

## O que já existe e esta entrega reaproveita

- Ação de permissão `finance:read` (D-0027): ADMIN, STAFF atribuído e dono do cliente; colaborador nunca. O portal já esconde o valor do plano do colaborador no servidor.
- Assinatura com valor mensal e dia de cobrança (`subscriptions`), ciclos, auditoria imutável, sino de notificações, validação de link HTTPS (`domain/external-link.ts`), regras de RLS por cliente e por audiência.

## Papéis e visibilidade (decisão proposta, ver "Decisões pendentes")

| Dado | ADMIN | STAFF atribuído | Dono do cliente | Colaborador |
|---|---|---|---|---|
| Cobranças e pagamentos | ler e escrever | **sem acesso por padrão** (concessão explícita para ler) | ler só as publicadas (ABERTA em diante) | nunca |
| Contratos | ler e escrever | sem acesso por padrão | ler só os compartilhados | nunca |
| Relatórios | ler e escrever | ler e escrever rascunho (sem publicar) | ler só os publicados | ler só os publicados |
| Painel financeiro da agência | ver | não | não | não |

Rascunho nunca chega ao cliente. Observações internas (campo separado) nunca chegam ao cliente, nem por DTO nem por RLS.

## Histórias priorizadas

### P1. Cobranças e pagamentos (financeiro)
- Jornada: o admin abre a assinatura de um cliente, cria uma cobrança (competência, vencimento, valor, descrição, link do boleto HTTPS, instrução PIX, observação compartilhada e observação interna), revisa e a **emite** (RASCUNHO vira ABERTA). O dono do cliente é avisado no sino, abre `/portal/finance`, vê valor, vencimento, saldo, situação e o botão do boleto (link externo em nova aba). Quando o dinheiro entra, o admin **registra o pagamento** (valor, data, método, referência, comprovante por link) depois de uma confirmação; o saldo e a situação atualizam.
- **Cobrança recorrente opcional**: "Gerar cobrança do mês" mostra uma prévia (valor da assinatura, dia de cobrança, competência) e só cria depois do "confirmar". Uma por assinatura e competência (duplicada é recusada). Nada é gerado sozinho nesta fase.
- Teste independente: criar cobrança de R$ 1.200,00, registrar R$ 500,00 (PARCIAL, saldo R$ 700,00), registrar R$ 700,00 (PAGA, saldo zero); o dono vê o saldo certo em cada passo.
- Critérios:
  - Dado cobrança ABERTA de 120000 centavos, quando 50000 são pagos, então situação PARCIAL e saldo 70000; quando mais 70000, então PAGA e saldo 0.
  - Dado pagamento maior que o saldo, então 409 e nada é gravado.
  - Dados 20 pagamentos simultâneos da mesma cobrança, então a soma nunca passa do valor e o resultado é o mesmo em qualquer ordem.
  - Dado o mesmo pedido de pagamento enviado duas vezes com a mesma chave de idempotência, então um só pagamento é criado e a segunda resposta é a mesma.
  - Dado pagamento errado, quando o admin o **estorna**, então nasce um evento de estorno ligado ao original, o saldo volta e nada é apagado (sem UPDATE nem DELETE em pagamento).
  - Dada cobrança com pagamento (não estornado), então valor, competência e cliente não mudam e ela não pode ser cancelada; cancelar exige antes estornar.
  - Dada cobrança RASCUNHO, então o cliente não a vê em lista, detalhe, API nem aviso.
  - Dado colaborador, então qualquer rota de cobrança, pagamento, contrato e painel financeiro responde recusa, e o valor não existe na resposta (não basta esconder na tela).
  - VENCIDA é calculada: saldo maior que zero e vencimento anterior ao dia de hoje **no fuso do cliente**; nunca é gravada.

### P2. Contratos
- Jornada: o admin cria um contrato do cliente (título, vigência, situação RASCUNHO, ENVIADO, ASSINADO ou ENCERRADO), anexa o documento por link e, se houver, o link de assinatura. Cada troca de documento cria uma **versão** nova. O dono vê os contratos **compartilhados** e baixa/abre o documento. ASSINADO exige evidência (link do documento assinado e data); o sistema nunca afirma assinatura sem isso.
- Teste independente: criar contrato, compartilhar, trocar o documento (versão 2) e conferir que o dono vê a versão atual e o histórico; o colaborador não vê nada.
- Critérios: contrato não compartilhado é invisível ao cliente; ASSINADO sem evidência é 422; versão antiga não é editável; vigência com fim antes do início é 422.

### P3. Relatórios
- Jornada: o admin (ou o STAFF atribuído, só rascunho) cria um relatório (tipo AUDITORIA_INICIAL, MENSAL ou OUTRO, período, título, resumo executivo, link do PDF), revisa e **publica**. Relatório publicado é um **retrato imutável**; correção cria nova versão (a anterior continua visível ao admin e marcada como substituída). O cliente (dono e colaborador) vê só os publicados e é avisado no sino.
- Relatório mensal: resumo executivo, entregas planejadas x realizadas (do progresso do ciclo, já existente), destaques, limitações, aprendizados e próximos passos como campos de texto. Indicadores com fonte e comparação entram na fase 4.
- Critérios: publicado não pode ser editado (nem por SQL, gatilho no banco); republicar cria versão N+1 e invalida nada do que o cliente já abriu; rascunho nunca chega ao cliente; STAFF não publica.

### P4. Painel financeiro e avisos
- Painel `/admin/finance` (só ADMIN): **receita contratada** (soma das mensalidades das assinaturas ativas), **receita recebida** no período (soma dos pagamentos válidos, descontados os estornos), **vencidas** (quantidade e saldo), **a vencer em 7 dias**. Contratada e recebida nunca se misturam e cada número diz como foi calculado.
- Avisos no sino: cobrança emitida (dono), pagamento registrado (dono), relatório publicado (dono e colaboradores), contrato compartilhado (dono). **Aviso de cobrança vencida** exige uma tarefa diária na VPS (hoje não existe agendador); fica como pendência da fase 4.
- Critérios: os números do painel batem com os dados de teste; colaborador e STAFF recebem recusa; aviso de cobrança só chega a quem tem `finance:read`.

## Regras de dinheiro (para o banco recusar mesmo se o código errar)

- Valores em **centavos inteiros** (BRL), sem decimal nem moeda variável. Valor da cobrança maior que zero e com teto.
- `payments`: sem UPDATE e sem DELETE para o papel do app; estorno é uma linha nova (`reversal_of`); um estorno só desfaz um pagamento uma vez; soma líquida de uma cobrança nunca é negativa nem passa do valor (gatilho + trava por cobrança, como a trava por cliente de arquivos).
- Situação PARCIAL e PAGA **derivada** da soma dos pagamentos (função no banco), não gravada, para nunca ficar inconsistente. Gravados: RASCUNHO, ABERTA, CANCELADA.
- Chave de idempotência obrigatória em criação de pagamento e de cobrança mensal.
- Toda ação financeira (emitir, cancelar, registrar, estornar, publicar, compartilhar) grava auditoria com quem, quando, valores antes e depois; sem número de documento pessoal nem link completo de boleto no registro.
- Link de boleto e de comprovante: HTTPS, sem usuário nem porta, host público (sem IP, `localhost` ou rede interna), aberto sempre com `rel="noopener noreferrer"` e aviso de que sai do sistema; o servidor nunca busca o link (sem SSRF).

## Tabelas e rotas (resumo)

- `invoices`, `payments` (imutável), `contracts`, `contract_versions`, `reports`, `report_versions`, todas com `client_id`, chaves compostas `(client_id, id)`, RLS por cliente e por audiência, `GRANT` mínimo, gatilhos `ENABLE ALWAYS`, migration com `.down.sql` ensaiado.
- Admin: `/admin/finance`, `/admin/finance/[cobrança]`, cobranças e contratos por cliente em `?client=`, `/admin/reports`. Portal: `/portal/finance` (só dono), `/portal/contracts` (só dono), `/portal/reports`.
- API própria no molde da fase 2 (CSRF, limite por pessoa, DTO com lista explícita, erros uniformes, `finance:read` e novas ações `finance:manage`, `contract:*`, `report:*`).

## Fora desta entrega

Emitir boleto, processar cartão ou PIX, conciliação bancária, nota fiscal, assinatura eletrônica própria, geração automática de PDF de relatório, cobrança automática por agendador, e-mail por evento, envio de PDF para o servidor (ver decisão 1), métricas e reuniões.

## Plano de testes

Unitários: saldo, situação derivada, vencimento no fuso do cliente, teto e arredondamento de valores, validação de link de boleto. Integração (banco real): isolamento por cliente e por papel em todas as tabelas, pagamento concorrente, idempotência, estorno, imutabilidade de pagamento e de relatório publicado, rascunho invisível, colaborador sem acesso. HTTP: o campo de valor não existe nas respostas do colaborador e do STAFF sem concessão. E2E: cobrança de ponta a ponta (emitir, pagamento parcial, total, estorno), contrato com versão, relatório publicado, painel financeiro; acessibilidade, celular e tema escuro. Mutação em cada regra de dinheiro. Ao final, `python scripts/verificar.py --executar`.

## Decisões do dono (2026-11-26) — spec aprovada para construir

1. **Documentos (contrato, relatório, comprovante): por link.** Nada de PDF enviado para a VPS (`UPLOADS_ENABLED` continua `false`).
2. **STAFF e financeiro:** padrão **sem acesso**; a agência concede por pessoa. O STAFF perde o `finance:read` que tinha por padrão (afeta o valor do plano no lado da agência).
3. **Pagamento acima do saldo:** **recusado** (409).
4. **Links de boleto:** qualquer **HTTPS público** (regras da seção "Regras de dinheiro"). **Acréscimo do dono: PIX pela chave da agência**, ver abaixo.
5. **Recibo:** página de **comprovante de pagamento com todos os dados essenciais de um recibo**, "sem valor fiscal" (ver abaixo).
6. **Cobrança do mês:** manual, com prévia e confirmação.
7. **Aviso de cobrança vencida:** fica para a fase 4 (agendador diário na VPS).
8. **Contrato ASSINADO:** exige link do documento assinado, data **e nome de quem assinou**.

### PIX (acréscimo da decisão 4): viabilidade e escopo

- **Viável, sem API e sem custo**, de um jeito: o sistema monta o **PIX "copia e cola" e o QR Code estáticos** (padrão BR Code do Banco Central) a partir da chave PIX da agência, com o **valor do saldo da cobrança** e um identificador da cobrança. O cliente paga no aplicativo do banco dele. O dinheiro cai direto na conta da agência; **o sistema nunca toca no dinheiro**.
- **Limite honesto:** o PIX estático **não avisa** o sistema quando é pago (não há webhook). Por isso o fluxo é o que o dono descreveu: o dinheiro chega na conta, o **admin confere e registra o pagamento** (com confirmação) e só então a cobrança muda de situação. Confirmação automática exigiria contratar um provedor de pagamento (PSP) com API de cobrança PIX, conta, certificados e webhook; isso mexe com dinheiro de terceiros, está **fora desta entrega** e fica como evolução futura por trás de uma interface (`PaymentProvider`), sem refazer o resto.
- **Configuração (só ADMIN):** tela "Configurações → Recebimento por PIX": tipo da chave (CPF/CNPJ, e-mail, telefone ou aleatória), chave, nome do beneficiário (até 25 caracteres) e cidade (até 15), exigidos pelo padrão. Trocar a chave é o ponto mais sensível (desviaria pagamentos): exige confirmação, grava auditoria com a chave **mascarada** antes e depois e avisa os outros administradores no sino.
- **Onde aparece:** no detalhe da cobrança do dono do cliente (ABERTA ou PARCIAL, saldo maior que zero): QR Code, botão "Copiar código PIX" e o aviso "Confira o nome do beneficiário no seu banco antes de pagar". O valor é sempre o **saldo atual** calculado no servidor; o cliente não escolhe valor.
- **Critérios:** o código gerado passa na conferência do CRC16 do padrão (vetor conhecido) e traz chave, valor, beneficiário, cidade e identificador corretos; nenhuma cobrança RASCUNHO, CANCELADA ou PAGA gera código; colaborador e outros clientes não recebem o código; sem chave configurada o botão não aparece (nunca um código vazio ou antigo); trocar a chave nunca altera cobranças já emitidas (o código é gerado na hora, com a chave vigente, e a troca fica na auditoria).

### Recibo (decisão 5): campos essenciais

Página de comprovante por pagamento, impressa pelo navegador, com: número do recibo (sequencial por agência e ano), data de emissão, **pagador** (cliente) e **recebedor** (nome da agência, e documento se o dono cadastrar), **valor em reais e por extenso**, **referente a** (descrição e competência da cobrança), **data do pagamento**, **forma de pagamento**, referência/comprovante, saldo restante da cobrança, local e a frase "Comprovante de pagamento sem valor fiscal". Pagamento estornado mostra o recibo como **cancelado**. O recebedor e o documento vêm de uma configuração da agência (mesma tela de "Configurações").

