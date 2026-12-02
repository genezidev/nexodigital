import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { addMemberRow, createClientRow, tag } from "./helpers/db";
import { loginAdmin, loginAs, makePerson, PASSWORD } from "./helpers/fase2";
import { openNavGroup } from "./helpers/ui";

// Fase 4.5, lote B: menus em grupos que abrem e fecham. O grupo da tela atual fica aberto, a escolha e lembrada, o teclado funciona,
// cada papel ve so o que pode, e a acessibilidade passa no computador e na gaveta do celular.

async function axe(page: Page, label: string) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  await page.waitForTimeout(400);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`), label).toEqual([]);
}

test.describe.serial("fase 4.5 lote B: menus em grupos", () => {
  let ownerEmail = "";
  let collabEmail = "";

  test.beforeAll(async () => {
    const suffix = tag();
    const id = await createClientRow(`Cliente Menu ${suffix}`);
    const owner = await makePerson(`Dona Menu ${suffix}`);
    const collab = await makePerson(`Colab Menu ${suffix}`);
    await addMemberRow(id, owner.id, "CLIENT_OWNER");
    await addMemberRow(id, collab.id, "CLIENT_COLLABORATOR");
    ownerEmail = owner.email;
    collabEmail = collab.email;
  });

  test("agencia: poucos itens no menu; grupo abre por clique e teclado; a tela atual fica aberta e a escolha e lembrada", async ({ browser }) => {
    const { page, context } = await loginAdmin(browser);
    const nav = page.getByRole("navigation", { name: "Administração" });
    for (const g of ["Clientes e planos", "Produção", "Resultados", "Financeiro", "Sistema"]) {
      await expect(nav.getByRole("button", { name: g, exact: true })).toHaveAttribute("aria-expanded", "false");
    }
    await expect(nav.getByRole("link", { name: "Roteiros" })).toBeHidden();
    const prod = nav.getByRole("button", { name: "Produção", exact: true });
    await prod.focus();
    await page.keyboard.press("Enter");
    await expect(prod).toHaveAttribute("aria-expanded", "true");
    await nav.getByRole("link", { name: "Roteiros" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Roteiros" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Roteiros" })).toHaveAttribute("aria-current", "page");
    await page.reload();
    await expect(nav.getByRole("button", { name: "Produção", exact: true })).toHaveAttribute("aria-expanded", "true");
    // fechar e lembrado ao recarregar, e entrar por um link direto de outro grupo abre aquele grupo
    await nav.getByRole("button", { name: "Produção", exact: true }).click();
    await page.reload();
    await expect(nav.getByRole("button", { name: "Produção", exact: true })).toHaveAttribute("aria-expanded", "false");
    await page.goto("/admin/audit");
    await expect(nav.getByRole("link", { name: "Auditoria" })).toBeVisible();
    await openNavGroup(nav, "Financeiro");
    await expect(nav.getByRole("link", { name: "Cobranças" })).toBeVisible();
    await axe(page, "menu da agencia aberto");
    await context.close();
  });

  test("dono ve Minha conta com dinheiro e equipe; colaborador ve Meu plano direto, sem dinheiro", async ({ browser }) => {
    const o = await loginAs(browser, ownerEmail, PASSWORD);
    const navO = o.page.getByRole("navigation", { name: "Portal" });
    await expect(navO.getByRole("link", { name: "Aprovações" })).toBeVisible(); // pede acao: fica solto no menu
    await openNavGroup(navO, "Minha conta");
    for (const l of ["Meu plano", "Financeiro", "Contratos", "Equipe"]) await expect(navO.getByRole("link", { name: l })).toBeVisible();
    await openNavGroup(navO, "Conteúdo");
    await openNavGroup(navO, "Resultados");
    await axe(o.page, "menu do dono aberto");
    await o.context.close();

    const c = await loginAs(browser, collabEmail, PASSWORD);
    const navC = c.page.getByRole("navigation", { name: "Portal" });
    await expect(navC.getByRole("button", { name: "Minha conta" })).toHaveCount(0);
    await expect(navC.getByRole("link", { name: "Meu plano" })).toBeVisible();
    for (const g of ["Conteúdo", "Resultados"]) await openNavGroup(navC, g);
    for (const l of ["Financeiro", "Contratos", "Equipe"]) await expect(navC.getByRole("link", { name: l })).toHaveCount(0);
    await c.context.close();
  });

  test("celular (360 px): a gaveta mostra os grupos, abre um e leva a tela; acessibilidade no claro e no escuro", async ({ browser }) => {
    for (const dark of [false, true]) {
      const { page, context } = await loginAs(browser, ownerEmail, PASSWORD, { width: 360, height: 740, dark });
      await page.getByRole("button", { name: "Abrir menu de navegação" }).click();
      const drawer = page.getByRole("dialog", { name: "Menu de navegação" });
      await openNavGroup(drawer, "Resultados");
      await axe(page, dark ? "gaveta escura" : "gaveta clara");
      await drawer.getByRole("link", { name: "Relatórios" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Relatórios" })).toBeVisible();
      await context.close();
    }
  });
});
