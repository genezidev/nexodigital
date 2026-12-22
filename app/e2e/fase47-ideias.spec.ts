import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { loginAdmin, loginAs, PASSWORD, seedRich } from "./helpers/fase2";
import { expectNoHorizontalScroll } from "./helpers/ui";

// Spec 0012, entrega D, no navegador: o cliente guarda uma ideia no celular e a agencia a marca como usada.

async function axe(page: Page, label: string) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  await page.waitForTimeout(400);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`), label).toEqual([]);
}

test("o cliente guarda uma ideia e a agencia marca como usada", async ({ browser }) => {
  test.setTimeout(240_000);
  const rich = await seedRich(browser, "Ideias");
  const client = await loginAs(browser, rich.collab.email, PASSWORD, { width: 390, dark: true });
  const p = client.page;
  await p.goto("/portal/ideas");
  await axe(p, "banco vazio");
  await p.getByRole("button", { name: "Nova ideia" }).click();
  const form = p.getByRole("dialog", { name: "Nova ideia" });
  await form.getByLabel("Link do Instagram").fill("https://exemplo.com.br/x");
  await form.getByLabel("Título").fill("Bastidores da entrega");
  await form.getByLabel("Formato").selectOption("REEL_HUMANIZADO");
  await form.getByRole("button", { name: "Salvar" }).click();
  await expect(form.getByText(/post ou Reel do Instagram/)).toBeVisible();
  await axe(p, "formulario de ideia");
  await form.getByLabel("Link do Instagram").fill("https://www.instagram.com/reel/ideiaFicticia1/");
  await form.getByRole("button", { name: "Salvar" }).click();
  const card = p.getByTestId("idea-card").filter({ hasText: "Bastidores da entrega" });
  await expect(card).toContainText("Disponível");
  await expect(card).toContainText("Cadastrada por você");
  await expect(p.locator("iframe")).toHaveCount(0);
  await expectNoHorizontalScroll(p);
  await axe(p, "lista de ideias no celular");

  const agency = await loginAdmin(browser);
  const a = agency.page;
  await a.goto(`/admin/ideas?client=${rich.clientId}`);
  const row = a.getByTestId("idea-card").filter({ hasText: "Bastidores da entrega" });
  await row.getByRole("button", { name: /Marcar como usada/ }).click();
  await a.getByRole("dialog", { name: "Marcar como usada" }).getByRole("button", { name: "Marcar", exact: true }).click();
  await expect(row).toContainText("Usada");
  await axe(a, "banco da agencia");
  await a.goto(`/admin/ideas?client=${rich.clientId}&view=cards&situacao=disponivel`);
  await expect(a.getByTestId("idea-card")).toHaveCount(0);
  await a.goto(`/admin/ideas?client=${rich.clientId}&view=cards&situacao=usada`);
  await expect(a.getByTestId("idea-card")).toHaveCount(1);
  await axe(a, "cards");
  await agency.context.close();

  await p.reload();
  await expect(card).toContainText("Usada");
  await expect(card.getByRole("button", { name: /Editar|Excluir/ })).toHaveCount(0);
  await client.context.close();
});
