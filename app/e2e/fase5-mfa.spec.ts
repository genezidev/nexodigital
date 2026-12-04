import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { totp } from "../tests/integration/helpers/totp";
import { createUserRow, tag, withDb } from "./helpers/db";
import { loginAs, PASSWORD } from "./helpers/fase2";
import { expectNoHorizontalScroll, loginViaUi, logoutViaUi } from "./helpers/ui";

// Spec 0009 no navegador (celular, tema escuro): aviso no painel, ativacao com a chave mostrada na tela, entrada com codigo
// e desativacao com um codigo de recuperacao. Usa um ADMIN so deste teste.

async function accessible(page: Page) {
  await page.waitForTimeout(400);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
  await expectNoHorizontalScroll(page);
}

test("administrador ativa o segundo fator, entra com o codigo e desativa", async ({ browser }) => {
  const name = `Admin Fator ${tag()}`;
  const user = await createUserRow({ name, role: "ADMIN", password: PASSWORD });
  const { page, context } = await loginAs(browser, user.email, PASSWORD, { width: 390, dark: true });

  const banner = page.getByRole("link", { name: "Ativar o segundo fator" });
  await expect(banner).toBeVisible();
  await banner.click();
  await page.waitForURL(/\/admin\/settings/);
  await page.getByRole("button", { name: "Ativar segundo fator" }).click();
  await page.getByLabel("Sua senha").fill(PASSWORD);
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("img", { name: "QR para o aplicativo autenticador" })).toBeVisible();
  const secret = (await page.getByRole("form", { name: "Confirmar o aplicativo" }).locator("code").innerText()).trim();
  await accessible(page);
  await page.getByLabel("Código do aplicativo").fill(totp(secret));
  await page.getByRole("button", { name: "Confirmar e ativar" }).click();
  const codes = page.getByRole("list", { name: "Códigos de recuperação" }).getByRole("listitem");
  await expect(codes).toHaveCount(10);
  const recovery = (await codes.first().innerText()).trim();
  await accessible(page);
  await page.getByRole("button", { name: "Já guardei os códigos" }).click();
  await expect(page.getByRole("button", { name: "Desativar" })).toBeVisible();
  await expect(banner).toHaveCount(0);

  await logoutViaUi(page, name);
  await page.getByLabel("E-mail").fill(user.email);
  await page.getByLabel("Senha", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  const codeForm = page.getByRole("form", { name: "Código de acesso" });
  await expect(codeForm).toBeVisible();
  await accessible(page);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/login/);

  await page.getByLabel("E-mail").fill(user.email);
  await page.getByLabel("Senha", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await page.getByLabel("Código do aplicativo").fill("000000");
  await page.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Código incorreto" })).toBeVisible();
  await page.getByLabel("Código do aplicativo").fill(totp(secret, 1));
  await page.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(page.getByRole("button", { name: /Menu da conta de/ })).toBeVisible();

  await page.goto("/admin/settings");
  await page.getByRole("button", { name: "Desativar", exact: true }).click();
  await page.getByLabel("Sua senha").fill(PASSWORD);
  await page.getByLabel("Código", { exact: true }).fill(recovery);
  await accessible(page);
  await page.getByRole("button", { name: "Desativar o segundo fator" }).click();
  await expect(page.getByRole("button", { name: "Ativar segundo fator" })).toBeVisible();
  await expect(banner).toBeVisible();

  await logoutViaUi(page, name);
  await loginViaUi(page, user.email, PASSWORD);
  await context.close();
  await withDb((c) => c.query("UPDATE users SET banned = true WHERE id = $1", [user.id]));
});
