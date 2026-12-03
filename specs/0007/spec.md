# "Meus posts" com prévia (fase 4.5, lote E, parte 3)

Estado: implementada e verificada em 2026-12-03, não publicada. Origem: pedido do dono de 2026-12-01; autorização em 2026-12-03 ("sim pode construir"), com um link real de post usado só para o teste manual (não vai para o repositório).

## O que a entrega faz

Aba **Meus posts** no portal (menu Conteúdo): as peças do cliente marcadas como publicadas (ou analisadas) que têm link, da mais recente para a mais antiga, com título, data, canal, formato, link para a publicação e para os detalhes. Em post ou Reel do Instagram há o botão **Ver prévia**.

## Critérios verificáveis

- Só aparece o que a pessoa já pode ver: peça compartilhada do cliente ativo, publicada ou analisada, com link. Peça interna, de outro cliente, sem link ou ainda não publicada não aparece.
- Nada do Instagram carrega antes do toque em "Ver prévia"; "Ocultar prévia" remove.
- A prévia é um quadro de `www.instagram.com` montado só a partir do código do post (o endereço digitado nunca vira o endereço do quadro). Nenhum script do Instagram roda dentro do Nexo, e nada da publicação é copiado ou guardado.
- A altura só é ajustada por mensagem vinda do próprio quadro e da origem do Instagram, dentro de limites.
- Link que não é post nem Reel do Instagram (perfil, story, outro canal) fica só com o link.
- Sem rolagem horizontal no celular; acessibilidade automática sem violações.

## Registrar post já publicado (autorizado em 2026-12-03, "Sim, criar atalho")

Na tela Conteúdos da agência, para o que foi publicado fora do fluxo do portal: título, link, data, formato, canal e um ciclo aberto.

- A peça nasce **Publicada**, compartilhada, **fora da cota**, sem versão, sem aprovação e sem aviso ao cliente.
- Fica marcada para sempre como registro (o banco não deixa marcar peça do fluxo nem tirar a marca); agência e cliente veem "sem aprovação no portal".
- Só a agência (ADMIN ou STAFF atribuído). Recusa link inválido (Instagram só instagram.com), data futura ou anterior a 2015, ciclo encerrado ou de outro cliente e link repetido no mesmo cliente.
- Migration `20261207100000_fase45_post_publicado` (uma coluna, uma restrição e um gatilho), com volta ensaiada.

## Limites

- Conta privada, inativa, com restrição de idade ou com incorporação desativada não mostra prévia: o Instagram exibe o aviso dele e o link continua.
- O quadro `/embed` é o mesmo que o código oficial de incorporação cria, mas usá-lo direto não está documentado pela Meta e pode mudar; se parar, resta o link.
- Ao abrir a prévia o Instagram recebe a visita (e pode usar os cookies dele).
- Post anterior ao portal só aparece depois de registrado (um por vez).
- Sem dependência nova.
- A data prevista da peça registrada é a data da publicação, mesmo fora do mês do ciclo escolhido.
