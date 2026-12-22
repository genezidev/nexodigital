# Spec 0012: ciclo pela mensalidade, exclusões, aprovação por prazo, Meus posts e banco de ideias

Pedido do dono em 2026-12-21. Vem antes dos lotes 4 e 5 da spec 0011. Publicação por entrega (A; B e C; D).

## Entrega A: ciclo pela mensalidade
- Cada ciclo tem data de início e de fim. Para mensalidade que começa no dia D, o ciclo vai do dia D até a véspera do dia D do mês seguinte (ex.: 10/12 a 09/01). Meses sem o dia D usam o último dia do mês.
- Os ciclos existentes recebem o período pela mesma regra, pelo ano e mês que já têm. Nada é apagado nem movido de ciclo.
- A data prevista de uma peça precisa estar dentro do período do ciclo (criar, editar, reagendar, registrar post).
- O ciclo aparece com o período (ex.: "10/12 a 09/01").
- Conteúdos: seletor de ciclo; mostra só o ciclo escolhido, que fica lembrado até trocar; opção "Todos os ciclos".
- Melhorias: pertencem ao ciclo cujo período contém a data delas; lista filtrada pelo ciclo escolhido; sem ciclo correspondente, aparecem em "Sem ciclo". O portal também filtra por ciclo.
- O administrador pode ajustar o período de um ciclo aberto.

## Entrega B: exclusões e aprovação por prazo
- Excluir conteúdo e roteiro, com confirmação, só o administrador. Some das telas da agência e do cliente e a cota é devolvida; uma cópia fica no banco por 14 dias (mesma exclusão dos demais itens).
- Peça aguardando aprovação há mais de 3 dias úteis (sábado e domingo não contam; feriados não são considerados): só o administrador pode aprovar. Fica registrado "aprovada pela agência por falta de resposta no prazo", nunca como aprovação do cliente. Vale para as que já estão paradas. Exemplo: enviada na sexta, o administrador pode aprovar a partir da quinta seguinte.

## Entrega C: Meus posts
- Post incluído por "Registrar post já publicado" tem selo "Bônus"; os demais, "Do pacote". Vale para os já registrados.
- Filtros: pacote ou bônus, ciclo, formato e busca por título.
- Lista (padrão) ou cards. "Ver prévia" abre uma janela (pop-up) e fecha sem perder o lugar.
- A agência tem a mesma tela, escolhendo o cliente.

## Entrega D: banco de ideias
- Menu em Produção (agência) e em Conteúdo (cliente responsável e colaborador). Cada cliente só vê as suas.
- Cadastro: link do Instagram (obrigatório), título, formato (arte/post, carrossel, story, reel, reel humanizado, reel animado), ciclo (opcional), observação (o que aproveitar).
- Mesmo link não entra duas vezes no mesmo cliente.
- Prévia em pop-up; lista ou cards; filtros por situação (disponível/usada), formato, ciclo, quem cadastrou e busca.
- Agência marca como usada (e desfaz), podendo ligar à peça criada. Cliente vê a situação.
- Editar e excluir: a agência, todas; o cliente, só as que cadastrou e ainda não usadas.
