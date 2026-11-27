import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { addMemberRow, createClientRow, tag } from "./helpers/db";
import { loginAs, makePerson, PASSWORD } from "./helpers/fase2";

// Avisos por e-mail no perfil (spec 0005, P5): a pessoa liga e desliga o e-mail imediato e o resumo diario, a escolha
// fica salva depois de recarregar, e a tela passa na checagem de acessibilidade em claro, escuro e celular.

test("perfil: avisos por e-mail ficam salvos e a tela e acessivel", async ({ browser }) => {
  const suffix = tag();
  const clientId = await createClientRow(`Cliente Avisos ${suffix}`);
  const owner = await makePerson(`Dona Avisos ${suffix}`);
  await addMemberRow(clientId, owner.id, "CLIENT_OWNER");

  const { page, context } = await loginAs(browser, owner.email, PASSWORD);
  await page.goto("/portal/profile");
  const immediate = page.getByRole("checkbox", { name: /E-mail na hora/ });
  const digest = page.getByRole("checkbox", { name: /Resumo diário/ });
  await expect(immediate).toBeChecked();
  await expect(digest).toBeChecked();

  await digest.uncheck();
  await expect(page.getByText("Preferência salva.")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("checkbox", { name: /Resumo diário/ })).not.toBeChecked();
  await expect(page.getByRole("checkbox", { name: /E-mail na hora/ })).toBeChecked();

  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
  await context.close();

  for (const dark of [true, false]) {
    const small = await loginAs(browser, owner.email, PASSWORD, { width: 360, height: 800, dark });
    await small.page.goto("/portal/profile");
    await expect(small.page.getByRole("checkbox", { name: /E-mail na hora/ })).toBeVisible();
    const r = await new AxeBuilder({ page: small.page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(r.violations.map((v) => v.id), dark ? "celular escuro" : "celular claro").toEqual([]);
    await small.context.close();
  }
});
