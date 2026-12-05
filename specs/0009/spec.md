# Segundo fator de login do administrador (fase 5)

Estado: aprovada pelo dono em 2026-12-04 ("Sim, construir") e construída no mesmo dia; publicada na 0.14.0 em 2026-12-04 (ativação pelo dono ainda pendente). Origem: item "MFA para o administrador" do roadmap; especificação mestre ("MFA para admin recomendado antes de produção"); pendência anotada na decisão D-0005.

## O que a entrega faz

Quem tem papel ADMIN pode exigir, além da senha, um código de 6 dígitos gerado por um aplicativo autenticador no celular (Google Authenticator, Microsoft Authenticator ou similar).

## Regras

| Assunto | Regra |
|---|---|
| Quem | só ADMIN. Equipe e pessoas do cliente continuam como hoje |
| Obrigatório? | não: o ADMIN ativa; enquanto não ativar, vê um aviso no painel. Ninguém fica trancado do lado de fora por causa da publicação |
| Ativar | em Configurações: pede a senha, mostra o QR (e a chave para digitar), e só vale depois de um código correto. As outras sessões da conta caem |
| Entrar | e-mail e senha, depois o código. Sem o código não existe sessão. O pedido de código vale 10 minutos |
| Aparelho confiável | opção "não pedir neste aparelho por 30 dias", desmarcada por padrão. Cai ao trocar ou redefinir a senha e ao desativar o segundo fator |
| Erros | 5 tentativas por pedido; 10 erros seguidos travam o segundo fator por 15 minutos. Um código já aceito não vale de novo |
| Códigos de recuperação | 10, de uso único, mostrados uma vez na ativação. Podem ser gerados de novo (senha e código), o que anula os antigos |
| Desativar | pede a senha e um código (ou um código de recuperação) |
| Perdi o celular e os códigos | comando rodado pelo dono dentro da VPS: desativa o segundo fator daquela conta e derruba as sessões. Não existe saída pela internet |
| Redefinir senha por e-mail | continua funcionando e **não** desliga o segundo fator |
| Entrar como a pessoa (suporte) | sem mudança: parte de uma sessão de ADMIN que já passou pelo código |
| Registro | ativar, desativar, gerar códigos, usar código de recuperação e o comando de emergência vão para a auditoria; o uso de código de recuperação e o comando também avisam no sino |

## Como

- Plugin `twoFactor` do Better Auth 1.7.27 (já instalado) com o `qrcode` que o projeto já usa. Segredo do autenticador e códigos de recuperação ficam cifrados no banco com a chave `BETTER_AUTH_SECRET`.
- Só as rotas de conferência do código entram na lista permitida de `/api/auth`. Ativar, desativar e gerar códigos passam por rotas do app, que exigem ADMIN, conferem senha e código e gravam a auditoria.
- O plugin não recusa a repetição de um código ainda dentro da validade; o app precisa recusar.
- O limite de tentativas do app cobre as rotas novas. A marca "já entrou deste endereço" só é gravada depois do código.
- Migration `20261210100000_fase5_segundo_fator`: tabela `two_factor` e coluna em `users`, com as mesmas proteções das tabelas de login. Para o aviso no sino, que não pertence a um cliente, `notifications.client_id` passou a aceitar vazio só no tipo `SECURITY_ALERT`, criado apenas pelo sistema e só para ADMIN.
- Qualquer troca de senha apaga o que estava pendente em nome da pessoa (aparelhos confiáveis, pedidos de código e links de redefinição), por gatilho no banco.

## Critérios verificáveis

- ADMIN sem segundo fator entra como hoje e vê o aviso; STAFF e cliente não veem a opção e recebem recusa nas rotas.
- Ativação sem código correto não muda o login. Depois de ativado, só a senha não cria sessão nem dá acesso a página ou rota protegida.
- Código errado, vencido, repetido ou código de recuperação já usado são recusados; os limites de tentativa valem.
- Aparelho confiável deixa de valer após troca de senha, redefinição ou desativação.
- Nenhum segredo, código ou chave aparece em log ou auditoria; no banco estão cifrados.
- Comando de emergência testado contra o banco de teste.
- Telas usáveis no celular, com verificação automática de acessibilidade.

## Prova (2026-12-04)

`python scripts/verificar.py --executar` verde de uma vez: dados fictícios, lint, tipos, unitários 764, integração 437, build, HTTP 266, e2e 123 de 123. Volta da migration ensaiada no banco de teste.

Não provado: leitura do QR por um aplicativo autenticador num celular de verdade (o teste calcula o código pelo mesmo padrão, RFC 6238); revisão independente de segurança.

## Publicação e volta

- Voltar para a versão anterior faz o login do ADMIN pedir só a senha; os dados do segundo fator ficam no banco sem uso.
- Trocar a `BETTER_AUTH_SECRET` invalida o segundo fator: usar o comando de emergência e ativar de novo.
- Antes de ativar na produção, ter a janela do SSH da VPS funcionando (é a saída de emergência).

## Fora desta entrega

Segundo fator para equipe e clientes, código por SMS ou e-mail, chave de acesso (passkey), obrigatoriedade.
