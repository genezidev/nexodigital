import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { addMemberRow, createClientRow, tag } from "./helpers/db";
import { loginAdmin, loginAs, makePerson, PASSWORD } from "./helpers/fase2";
import { openNavGroup } from "./helpers/ui";
// Fase 4.5, lote A (ajustes pedidos pelo dono depois de testar a 0.7.0): menu lateral que rola, seletor de cliente com busca que abre
// ao escolher e lembra o cliente ao trocar de aba e ao recarregar.

async function axe(page: Page, label: string) {
  // Selos e botoes animam a cor por ~150 ms; medir o contraste no meio da animacao deu falso alerta (de novo com a maquina ocupada).
  // Espera todas as animacoes e transicoes terminarem, em vez de um tempo fixo.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  await page.waitForTimeout(400);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`), label).toEqual([]);
}

test.describe.serial("fase 4.5 lote A", () => {
  let clientName = "";
  let otherName = "";
  let ownerEmail = "";

  test.beforeAll(async () => {
    const suffix = tag();
    clientName = `Cliente Busca ${suffix}`;
    otherName = `Outra Empresa ${suffix}`;
    const id = await createClientRow(clientName);
    await createClientRow(otherName);
    const owner = await makePerson(`Dona Busca ${suffix}`);
    await addMemberRow(id, owner.id, "CLIENT_OWNER");
    ownerEmail = owner.email;
  });

  test("menu lateral da agencia e do cliente rola quando a tela e baixa: o ultimo item fica alcancavel", async ({ browser }) => {
    for (const who of ["admin", "owner"] as const) {
      const { page, context } = who === "admin" ? await loginAdmin(browser, { width: 1280, height: 320 }) : await loginAs(browser, ownerEmail, PASSWORD, { width: 1280, height: 320 });
      const nav = page.getByRole("navigation", { name: who === "admin" ? "Administração" : "Portal" }).first();
      const info = await nav.evaluate((el) => ({ scrolls: el.scrollHeight > el.clientHeight, overflowY: getComputedStyle(el).overflowY }));
      expect(info, who).toEqual({ scrolls: true, overflowY: "auto" });
      await nav.evaluate((el) => el.scrollTo(0, el.scrollHeight));
      const last = nav.getByRole("link").last();
      await expect(last).toBeInViewport();
      await context.close();
    }
  });

  test("seletor de cliente: busca pelo nome, abre ao escolher e lembra ao trocar de aba e ao recarregar", async ({ browser }) => {
    const { page, context } = await loginAdmin(browser);
    await page.goto("/admin/meetings");
    await expect(page.getByRole("heading", { name: "Escolha um cliente" })).toBeVisible();
    const combo = page.getByRole("combobox", { name: "Cliente" });
    await combo.click();
    await expect(page.getByRole("option", { name: clientName })).toBeVisible();
    await combo.fill("busca");
    await expect(page.getByRole("option")).toHaveCount(1); // so o cliente que tem "busca" no nome
    await expect(page.getByRole("option", { name: otherName })).toHaveCount(0);
    await combo.fill("zzzz");
    await expect(page.getByText("Nenhum cliente com esse nome.")).toBeVisible();
    await combo.fill("BUSCA"); // sem diferenciar maiusculas
    await page.getByRole("option", { name: clientName }).click();
    // abriu sem botao "Abrir": a tela do cliente aparece
    await expect(page).toHaveURL(/\/admin\/meetings\?client=/);
    await expect(page.getByRole("heading", { level: 1, name: "Reuniões" })).toBeVisible();
    await expect(page.getByText(clientName).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Nova reunião" })).toBeVisible();
    // trocar de aba pelo menu: o cliente continua escolhido
    await openNavGroup(page, "Resultados");
    await page.getByRole("link", { name: "Melhorias", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Melhorias" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Nova melhoria" })).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Cliente" })).toHaveValue(clientName);
    // recarregar tambem
    await page.reload();
    await expect(page.getByRole("button", { name: "Nova melhoria" })).toBeVisible();
    // teclado: seta + Enter escolhem
    const c2 = page.getByRole("combobox", { name: "Cliente" });
    await c2.click();
    await c2.fill("outra");
    await c2.press("ArrowDown");
    await c2.press("Enter");
    await expect(page.getByRole("combobox", { name: "Cliente" })).toHaveValue(otherName);
    // espera a navegacao para o outro cliente terminar (a pagina tem titulo) antes de medir acessibilidade
    await expect(page).toHaveURL(/client=/);
    await expect(page).toHaveTitle(/Melhorias/);
    await expect(page.getByRole("button", { name: "Nova melhoria" })).toBeVisible();
    await axe(page, "seletor de cliente");
    await context.close();
  });
});
