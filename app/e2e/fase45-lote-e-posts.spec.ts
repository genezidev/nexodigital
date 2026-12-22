import AxeBuilder from "@axe-core/playwright";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { loginAdmin, loginAs, PASSWORD, seedRich, today, type Rich } from "./helpers/fase2";
import { expectNoHorizontalScroll } from "./helpers/ui";

// Spec 0007 no navegador. O Instagram e SIMULADO (o teste nao chama servico externo): conferimos o que o Nexo faz.

async function axe(page: Page, label: string) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  await page.waitForTimeout(400);
  const result = await new AxeBuilder({ page }).exclude("iframe").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`), label).toEqual([]);
}

async function fakeInstagram(context: BrowserContext) {
  const asked: string[] = [];
  await context.route(/^https:\/\/([a-z0-9-]+\.)*instagram\.com\//, async (route) => {
    asked.push(route.request().url());
    await route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><html lang="pt-BR"><title>previa ficticia</title><p>PREVIA FICTICIA</p><script>parent.postMessage(JSON.stringify({type:"MEASURE",details:{height:777}}),"*")</script>',
    });
  });
  return asked;
}

test.describe.serial("meus posts", () => {
  let rich: Rich;

  test.beforeAll(async ({ browser }) => {
    rich = await seedRich(browser, "Posts");
  });

  test("o dono abre pelo menu; a previa so carrega no toque, abre em janela e fecha", async ({ browser }) => {
    const { page, context } = await loginAs(browser, rich.owner.email, PASSWORD);
    const asked = await fakeInstagram(context);
    await page.getByRole("navigation").getByRole("button", { name: "Conteúdo" }).first().click();
    await page.getByRole("link", { name: "Meus posts" }).first().click();
    const card = page.getByTestId("post-card");
    await expect(card).toHaveCount(1);
    await expect(card).toContainText("Carrossel de dicas");
    await expect(card.getByRole("link", { name: /Abrir a publicação/ })).toHaveAttribute("href", "https://www.instagram.com/p/exemplo-ficticio/");
    await expect(page.locator("iframe")).toHaveCount(0);
    expect(asked).toEqual([]);
    await card.getByRole("button", { name: /Ver prévia/ }).click();
    const janela = page.getByRole("dialog");
    const frame = page.locator('iframe[title^="Prévia no Instagram"]');
    await expect(frame).toHaveAttribute("src", "https://www.instagram.com/p/exemplo-ficticio/embed/captioned/");
    await expect(page.frameLocator('iframe[title^="Prévia no Instagram"]').getByText("PREVIA FICTICIA")).toBeVisible();
    await expect(frame).toHaveCSS("height", "777px");
    await axe(page, "meus posts com previa");
    await page.setViewportSize({ width: 360, height: 780 });
    await expectNoHorizontalScroll(page);
    // abaixo de 326 px o Instagram corta a imagem
    expect((await frame.boundingBox())!.width).toBeGreaterThanOrEqual(326);
    await janela.getByRole("button", { name: "Fechar" }).click();
    await expect(page.locator("iframe")).toHaveCount(0);
    await context.close();
  });

  test("o colaborador tambem ve, no celular e no tema escuro", async ({ browser }) => {
    const { page, context } = await loginAs(browser, rich.collab.email, PASSWORD, { width: 390, dark: true });
    await page.goto("/portal/posts");
    await expect(page.getByTestId("post-card")).toHaveCount(1);
    await expectNoHorizontalScroll(page);
    await axe(page, "meus posts escuro");
    await context.close();
  });

  test("a agencia registra um post antigo pela tela e o cliente o ve marcado", async ({ browser }) => {
    const agency = await loginAdmin(browser);
    const a = agency.page;
    await a.goto(`/admin/contents?client=${rich.clientId}`);
    await a.getByRole("button", { name: "Registrar post já publicado" }).click();
    const dialog = a.getByRole("dialog", { name: "Registrar post já publicado" });
    await dialog.getByLabel("Título").fill("Post antigo da inauguração");
    await dialog.getByLabel("Link da publicação").fill("https://exemplo.com.br/p/errado");
    await dialog.getByLabel("Data da publicação").fill(today().dayIso(1));
    await dialog.getByRole("button", { name: "Registrar", exact: true }).click();
    await expect(dialog.getByText(/precisa ser um link HTTPS válido/i)).toBeVisible();
    await axe(a, "formulario de registro");
    await dialog.getByLabel("Link da publicação").fill("https://www.instagram.com/reel/exemploAntigo1/");
    await dialog.getByRole("button", { name: "Registrar", exact: true }).click();
    await expect(dialog).toBeHidden();
    await a.getByRole("link", { name: "Post antigo da inauguração" }).click();
    await expect(a.getByText("Registrada sem aprovação no portal")).toBeVisible();
    await agency.context.close();

    const { page, context } = await loginAs(browser, rich.owner.email, PASSWORD);
    await fakeInstagram(context);
    await page.goto("/portal/posts");
    const card = page.getByTestId("post-card").filter({ hasText: "Post antigo da inauguração" });
    await expect(card).toContainText("Bônus");
    await card.getByRole("button", { name: /Ver prévia/ }).click();
    await expect(page.getByRole("dialog").locator("iframe")).toHaveAttribute("src", "https://www.instagram.com/reel/exemploAntigo1/embed/captioned/");
    await page.getByRole("dialog").getByRole("button", { name: "Fechar" }).click();
    await card.getByRole("link", { name: "Post antigo da inauguração" }).click();
    await expect(page.getByText("não passou por aprovação no portal", { exact: false })).toBeVisible();
    await axe(page, "detalhe do registro no portal");
    await context.close();
  });

  test("a agencia remove o registro com confirmacao e ele some para o cliente", async ({ browser }) => {
    const agency = await loginAdmin(browser);
    const a = agency.page;
    await a.goto(`/admin/contents?client=${rich.clientId}`);
    await a.getByRole("link", { name: "Post antigo da inauguração" }).click();
    await a.getByRole("button", { name: "Remover registro" }).click();
    const confirm = a.getByRole("alertdialog", { name: "Remover este registro?" });
    await expect(confirm).toBeVisible();
    await axe(a, "confirmacao de remocao");
    await confirm.getByRole("button", { name: "Remover registro" }).click();
    await expect(a.getByText("Registro removido.")).toBeVisible();
    await expect(a.getByRole("button", { name: "Remover registro" })).toHaveCount(0);
    await expect(a.getByText("Registro removido", { exact: true })).toBeVisible();
    await axe(a, "detalhe do registro removido");
    await agency.context.close();

    const { page, context } = await loginAs(browser, rich.owner.email, PASSWORD);
    await page.goto("/portal/posts");
    await expect(page.getByTestId("post-card")).toHaveCount(1);
    await expect(page.getByText("Post antigo da inauguração")).toHaveCount(0);
    await context.close();
  });
});
