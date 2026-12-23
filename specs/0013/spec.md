# LGPD: aviso de privacidade, cópia dos próprios dados e guarda

Estado: publicada na 0.24.0 em 2026-12-23, pedido pelo dono ("fazer de acordo com a lei brasileira"). Controlador: Nexo Digital (CNPJ na página). Prazos de guarda aprovados pelo dono; texto ainda sem revisão de advogado.

## Entrega
- Página pública `/privacidade`, com link nas telas de entrada e no perfil.
- "Baixar meus dados" no perfil (JSON): conta, empresas, sessões, preferências, aparelhos e avisos. Sem senha, token, segredo ou dado de outra pessoa; recusado no modo suporte.
- Contato do titular: variável `PRIVACY_EMAIL` no ambiente do app, preenchida pelo dono (fora do código).

## Pedidos de titular (processo)
Chegam pelo contato do aviso; responder em até 15 dias. Confirmar a identidade pela conta. Correção de nome: no perfil. Exclusão de um cliente inteiro: ficha do cliente. Exclusão de uma pessoa só: hoje manual (tirar o acesso e pedir ajuste técnico).

## Antes de publicar
- [x] Dono aprovar os prazos (contrato ativo; 5 anos para financeiro e contratos; 14 dias no servidor e 90 dias no R2). Aprovado em 2026-12-23.
- [x] Regra no R2 que apaga cópias com mais de 90 dias (criada em 2026-12-23).
- [x] Dono preencher `PRIVACY_EMAIL` na VPS.

## Incidente com dados
Conter (tirar acesso, trocar segredos), anotar o que vazou e quando, avisar o dono, e comunicar a ANPD e as pessoas afetadas quando houver risco ou dano relevante.

## Registro simplificado das operações
Titulares: equipe da agência e pessoas das empresas clientes. Dados: identificação, acesso, atividade no sistema, financeiro do serviço. Base: execução de contrato, obrigação legal e legítimo interesse (segurança). Operadores: provedor da VPS, Cloudflare (cópia), Resend (e-mail), serviços de push. Transferência internacional: sim.
