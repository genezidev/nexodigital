# Quinta entrega: indicadores, central de links, melhorias, reuniões e notificações por e-mail (fase 4)

Status: **rascunho para o dono aprovar**. Nada foi construído. Fonte: `contexto/ESPECIFICACAO-MESTRE.md` seções 5.1 (dashboards), 5.4 (indicadores e central de links), 5.6 (melhorias e reuniões), 8 (modelo), 10 (linha de base do primeiro cliente) e 11 (fase 4: "importação validada, comparação correta, dashboard real e evidências compartilhadas"). Integrações com Meta e Postiz continuam fora (fase 6).

## Objetivo

A agência registra os números de cada cliente com fonte e prova, compara períodos sem enganar, mostra o que foi feito (melhorias) e combinado (reuniões), e o sistema avisa quem precisa agir, também por e-mail e todo dia pela manhã. O cliente vê resultados que ele consegue entender e confiar. **Nenhum número é inventado**: dado ausente é "não informado", nunca zero.

## O que já existe e esta entrega reaproveita

Sino de notificações (tipos e públicos por papel), Resend configurado e testado, financeiro e contratos (para lembretes), ciclos e progresso de entregas, permissões por papel, auditoria imutável, validação de link HTTPS, painel da agência, relatórios (onde os indicadores aparecem como retrato).

## Papéis e visibilidade

| Dado | ADMIN | STAFF atribuído | Dono e colaborador do cliente |
|---|---|---|---|
| Indicadores e links | ler e escrever | ler e escrever (rascunho de importação, sem confirmar) | ler só o **publicado** (compartilhado) |
| Melhorias | ler e escrever | ler e escrever | ler só as compartilhadas |
| Reuniões, pauta e ata | ler e escrever | ler e escrever | ler só o compartilhado; tarefas atribuídas a eles |
| Preferências de aviso | as próprias | as próprias | as próprias |

Cliente nunca altera indicador, link, melhoria nem ata. Nota interna nunca chega ao cliente (tabela própria ou coluna escondida por RLS, como nas cobranças).

## Histórias priorizadas

### P1. Indicadores (métricas) e comparação válida
- Jornada: o admin cadastra a **conta/canal** do cliente (rede, @, origem) e registra **métricas**: nome, unidade, período (início e fim), data da coleta, **fonte**, valor, **método** (manual ou importação), observação, link de evidência e responsável. Seguidores são retrato de um dia; visualizações, interações, visitas e cliques são de um período. O cliente vê os números **publicados** com comparação.
- **Importação CSV/JSON**: envia o arquivo, vê a **prévia**, mapeia colunas, o sistema valida datas e números, aponta erros linha a linha, detecta duplicados (mesma métrica, conta, período e fonte), e só grava depois de confirmar, tudo numa transação. Nunca sobrescreve em silêncio: valor diferente para a mesma chave vira **nova revisão** com a anterior guardada. Exporta CSV por cliente e período.
- **Comparação**: só entre períodos **equivalentes** (mesmo tamanho, mesma definição e fonte). Variação = (atual − anterior) ÷ anterior × 100 se anterior > 0, senão "N/D". Alcance e contas únicas **nunca** são somados entre períodos que se sobrepõem. Taxas mostram o denominador. Cliques não são leads nem vendas.
- Critérios: valor ausente aparece como "não informado" (nunca 0); janelas sobrepostas não somam; mesma chave com valor diferente cria revisão e não perde a anterior; importar duas vezes o mesmo arquivo não duplica nada; arquivo com data inválida ou número com vírgula errada é recusado linha a linha com a explicação; cliente só vê publicado; CSV de outro cliente nunca entra.
- Linha de base do primeiro cliente (4.777 seguidores, 6.020 visualizações etc.) entra só com o CSV original, **preservando período e definições**, e nunca como resultado posterior à contratação.

### P2. Central de links
- Cadastro manual por página de links: destino, origem, UTM quando houver, e números de visitas e cliques (total e por botão) por período, com fonte. Não presume API de terceiros (nem do Abre.bio) e não busca nada na internet. O cliente vê o publicado.

### P3. Melhorias
- Registro de ação: categoria (contratado, bônus, adicional), título, descrição, benefício **esperado** ou **observado** (separados), data, status individual, evidências (links) e visibilidade. Não marca tudo como concluído. Bônus e adicionais não consomem a cota de peças. O cliente vê as compartilhadas e concluídas.

### P4. Reuniões
- Agendar (data, hora, fuso, participantes, link, pauta), registrar ata, decisões e tarefas com responsável e prazo. O cliente vê o compartilhado e as tarefas dele. "Próxima reunião" aparece no painel do cliente.

### P5. Notificações por e-mail e agendador diário
- **Preferências por pessoa**: quais tipos de aviso quer também por e-mail, e um resumo diário opcional. O e-mail nunca leva o conteúdo sensível, só o título e um link para entrar; sem disparo duplicado (chave de deduplicação por pessoa, evento e dia); respeita o limite do plano do Resend (100 por dia: fila e resumo, não um e-mail por evento quando houver muitos).
- **Agendador diário na VPS** (uma tarefa no cron que chama o app): avisos de cobrança que vai vencer ou venceu (dono e agência), peça com aprovação parada, gravação pendente, reunião amanhã, ciclo perto do fim. O ponto central da regra de negócio está no app (testável); o cron só dispara.
- Critérios: cada evento notifica só quem tem permissão; colaborador nunca recebe aviso de dinheiro; repetir a tarefa no mesmo dia não duplica aviso nem e-mail; e-mail falho não derruba nada e é tentado de novo uma vez.

### P6. Painéis
- Admin: pendências por cliente (aprovações paradas, gravações, relatórios a publicar, cobranças vencidas, reuniões da semana). Cliente: saudação, período, data de atualização, plano, progresso de entregas, métricas **com comparação válida**, ações necessárias, melhorias recentes, próxima reunião e vencimento. Sem gamificação enganosa: progresso de entrega não é crescimento comercial.

## Tabelas e rotas (resumo)

`social_accounts`, `metric_snapshots` (com `revision` e `supersedes_id`), `metric_imports` e `metric_import_rows` (prévia e erros), `link_pages`, `link_buttons`, `link_metrics`, `improvements`, `meetings`, `meeting_participants`, `action_items`, `notification_preferences`, `email_outbox` (fila com chave de deduplicação), todas com `client_id` (exceto preferências), chaves compostas, RLS por cliente e papel, `GRANT` mínimo, gatilhos `ENABLE ALWAYS` (revisão nunca apaga, publicado não muda), migration com `.down.sql` ensaiado. API no molde das fases 2 e 3.

## Fora desta entrega

API do Instagram, Meta ou Postiz, leitura automática de redes (nada de raspagem), gráficos avançados de previsão, importação de PDF, mensagens entre pessoas, notificações push, WhatsApp.

## Plano de testes

Unitários: comparação (anterior zero ou ausente), períodos equivalentes e sobrepostos, validação de CSV (datas, números em pt-BR, colunas), deduplicação e revisão, deduplicação de e-mail. Integração (banco real): isolamento por cliente e papel em todas as tabelas, importação transacional (erro numa linha não grava nada), revisão preservada, preferências, fila de e-mail sem duplicar. HTTP: o cliente não recebe rascunho, nota interna nem dado de outro cliente. E2E: importar CSV com prévia e erros, comparação no painel do cliente, reunião e ata compartilhadas, resumo de avisos; acessibilidade, celular e tema escuro. Mutação em cada regra de comparação e de dado ausente. Ao final, `python scripts/verificar.py --executar`.

## Decisões pendentes do dono

1. **Indicadores publicados:** o cliente só vê o que a agência **publicar** (como nos relatórios), ou vê tudo que for cadastrado? Recomendo **publicar por período**, para você revisar antes.
2. **Importação:** aceitar o CSV de exportação do Instagram Insights como está (com mapeamento de colunas guardado para a próxima vez)? Preciso de **um exemplo real do arquivo** (sem dados pessoais) para o mapeamento inicial.
3. **E-mail:** só **resumo diário** (um por pessoa, com o plano grátis de 100 por dia), ou também um e-mail imediato para eventos importantes (cobrança emitida, relatório publicado)? Recomendo imediato só para cobrança e relatório, e resumo para o resto.
4. **Agendador:** posso usar o cron da própria VPS (uma linha, junto do backup) para disparar a tarefa diária? Horário sugerido: 08:00 no fuso de Maceió.
5. **Fuso dos avisos:** usar o fuso de cada cliente (hoje Maceió) para "vence hoje" e "reunião amanhã"?
6. **Linha de base do primeiro cliente:** você importa o CSV original ou prefere que eu deixe só a tela pronta?
7. **Ordem dentro da fase:** sugiro P5 (e-mail e agendador) **antes** de P1 a P4, porque o resumo diário já tem valor com o que existe (cobrança, aprovação, gravação), ou prefere indicadores primeiro?
