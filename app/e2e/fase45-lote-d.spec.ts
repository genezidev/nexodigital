import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { addMemberRow, createClientRow, tag } from "./helpers/db";
import { loginAdmin, loginAs, makePerson, newPage, PASSWORD } from "./helpers/fase2";
import { expectNoHorizontalScroll } from "./helpers/ui";

// Fase 4.5, lote D: o administrador cria a senha temporaria, a pessoa cria a dela, e o administrador entra como ela (somente leitura).

async function axe(page: Page, label: string) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  await page.waitForTimeout(400);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`), label).toEqual([]);
}

test.describe.serial("fase 4.5 lote D: suporte ao cliente", () => {
  const suffix = tag();
  const clientName = `Cliente Suporte ${suffix}`;
  const personName = `Dona Suporte ${suffix}`;
  let clientId = "";
  let email = "";

  test.beforeAll(async () => {
    clientId = await createClientRow(clientName);
    const person = await makePerson(personName);
    email = person.email;
    await addMemberRow(clientId, person.id, "CLIENT_OWNER");
  });

  async function openMenu(page: Page, item: string) {
    await page.goto(`/admin/clients/${clientId}`);
    await page.getByRole("button", { name: `Ações para ${personName}` }).click();
    await page.getByRole("menuitem", { name: item }).click();
  }

  test("senha temporaria, troca obrigatoria no primeiro acesso", async ({ browser }) => {
    const { page, context } = await loginAdmin(browser);
    await openMenu(page, "Criar senha temporária");
    const dialog = page.getByRole("dialog", { name: `Criar senha temporária para ${personName}?` });
    await axe(page, "confirmacao da senha temporaria");
    await dialog.getByRole("button", { name: "Criar senha temporária" }).click();
    const message = page.getByLabel("Mensagem com o acesso");
    await expect(message).toBeVisible();
    await axe(page, "senha temporaria criada");
    const temp = /Senha temporária: (\S+)/.exec(await message.inputValue())![1];
    await page.getByRole("button", { name: "Concluir" }).click();
    await context.close();

    for (const opts of [{ width: 360, height: 740, dark: true }, { width: 1440 }]) {
      const { page: p, context: c } = await newPage(browser, opts);
      await p.goto("/login");
      await p.getByLabel("E-mail").fill(email);
      await p.getByLabel("Senha", { exact: true }).fill(temp);
      await p.getByRole("button", { name: "Entrar", exact: true }).click();
      await expect(p.getByRole("heading", { name: "Crie a sua senha" })).toBeVisible();
      await expectNoHorizontalScroll(p);
      await axe(p, `criar senha ${opts.width}`);
      await p.goto("/portal/plan"); // nenhuma outra tela abre antes da troca
      await expect(p.getByRole("heading", { name: "Crie a sua senha" })).toBeVisible();
      if (opts.width === 1440) {
        await p.getByLabel("Senha temporária", { exact: true }).fill(temp);
        await p.getByLabel("Nova senha", { exact: true }).fill(PASSWORD);
        await p.getByLabel("Repita a nova senha").fill(PASSWORD);
        await p.getByRole("button", { name: "Salvar minha senha" }).click();
        await expect(p.getByRole("button", { name: `Menu da conta de ${personName}` })).toBeVisible();
        await expect(p).toHaveURL(/\/portal/);
      }
      await c.close();
    }
    const again = await loginAs(browser, email, PASSWORD);
    await expect(again.page).toHaveURL(/\/portal/);
    await again.context.close();
  });

  test("entrar como a pessoa: faixa, somente leitura e volta", async ({ browser }) => {
    for (const opts of [{ width: 1440 }, { width: 360, height: 740, dark: true }]) {
      const { page, context } = await loginAdmin(browser, opts);
      await openMenu(page, "Entrar como esta pessoa");
      await page.getByRole("button", { name: "Entrar como a pessoa" }).click();
      const banner = page.getByRole("region", { name: "Modo suporte" });
      await expect(banner).toContainText(personName);
      await expect(page).toHaveURL(/\/portal/);
      await expectNoHorizontalScroll(page);
      await axe(page, `portal em suporte ${opts.width}`);
      await page.goto("/portal/profile");
      await page.getByLabel("Senha atual").fill(PASSWORD);
      await page.getByLabel("Nova senha", { exact: true }).fill("senha-que-nao-pode-entrar-1");
      await page.getByLabel("Repita a nova senha").fill("senha-que-nao-pode-entrar-1");
      await page.getByRole("button", { name: "Alterar senha" }).click();
      await expect(page.getByText("No modo suporte nada pode ser alterado.")).toBeVisible();
      await banner.getByRole("button", { name: "Encerrar suporte" }).click();
      await expect(page).toHaveURL(new RegExp(`/admin/clients/${clientId}`));
      await expect(page.getByText("Suporte: acesso encerrado").first()).toBeVisible();
      await context.close();
    }
  });
});
