// Modelos de e-mail (texto simples e HTML minimo). Todo valor variavel passa por escapeHtml.
export function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function layout(title: string, paragraphs: string[], link: { label: string; url: string }, footer: string) {
  const html = `<!doctype html><html lang="pt-BR"><body style="font-family:Arial,Helvetica,sans-serif;color:#1a1a1a;line-height:1.5">
<h2 style="margin:0 0 16px">${escapeHtml(title)}</h2>
${paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join("\n")}
<p><a href="${escapeHtml(link.url)}" style="display:inline-block;padding:10px 18px;background:#1a1a1a;color:#ffffff;text-decoration:none;border-radius:6px">${escapeHtml(link.label)}</a></p>
<p style="font-size:13px;color:#555">Se o botao nao funcionar, copie este endereco no navegador:<br>${escapeHtml(link.url)}</p>
<p style="font-size:13px;color:#555">${escapeHtml(footer)}</p>
</body></html>`;
  const text = [title, "", ...paragraphs, "", `${link.label}: ${link.url}`, "", footer].join("\n");
  return { html, text };
}

export function invitationEmail(input: { url: string; days: number }) {
  const { html, text } = layout(
    "Voce foi convidado(a) para o Nexo",
    ["Criamos um acesso para voce. Use o botao abaixo para definir seu nome e sua senha.", `O convite vale por ${input.days} dias e so pode ser usado uma vez.`],
    { label: "Aceitar o convite", url: input.url },
    "Se voce nao esperava este convite, pode ignorar esta mensagem.",
  );
  return { subject: "Seu convite para o Nexo", html, text };
}

export function resetPasswordEmail(input: { url: string }) {
  const { html, text } = layout(
    "Redefinir sua senha",
    ["Recebemos um pedido para redefinir a senha da sua conta.", "O link vale por pouco tempo e so pode ser usado uma vez."],
    { label: "Criar nova senha", url: input.url },
    "Se voce nao fez este pedido, ignore esta mensagem: sua senha continua a mesma.",
  );
  return { subject: "Redefinicao de senha do Nexo", html, text };
}

/** Aviso importante (cobranca emitida, relatorio publicado): so o titulo e o cliente, nunca valor nem conteudo. */
export function notificationEmail(input: { title: string; clientName: string; url: string }) {
  const { html, text } = layout(
    input.title,
    [`Cliente: ${input.clientName}`, "Entre no Nexo para ver os detalhes."],
    { label: "Abrir no Nexo", url: input.url },
    "Voce pode desligar estes e-mails em Meu perfil, Avisos por e-mail.",
  );
  return { subject: `${input.title} - Nexo`, html, text };
}

/** Resumo diario: lista so titulo e cliente de cada aviso nao lido; o conteudo fica dentro do sistema. */
export function digestEmail(input: { items: { title: string; clientName: string }[]; more: number; url: string }) {
  const lines = input.items.map((i) => `${i.title} (${i.clientName})`);
  if (input.more > 0) lines.push(`... e mais ${input.more}.`);
  const total = input.items.length + input.more;
  const { html, text } = layout(
    total === 1 ? "Voce tem 1 aviso novo" : `Voce tem ${total} avisos novos`,
    lines,
    { label: "Abrir o Nexo", url: input.url },
    "Voce pode desligar este resumo em Meu perfil, Avisos por e-mail.",
  );
  return { subject: total === 1 ? "1 aviso novo no Nexo" : `${total} avisos novos no Nexo`, html, text };
}
