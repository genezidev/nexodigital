import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { tag, withDb } from "./helpers/db";
import { apiOk, loginAdmin, loginAs, PASSWORD, seedRich, today } from "./helpers/fase2";
import { expectNoHorizontalScroll } from "./helpers/ui";

// Spec 0011, lote 1, no navegador: situacao clara dos conteudos e o pedido de ajuste do roteiro no celular, no tema escuro.

async function axe(page: Page, label: string) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  await page.waitForTimeout(400);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`), label).toEqual([]);
}

test("analisado mostra publicado, aprovado vencido diz publicacao atrasada e o cliente pede ajuste no roteiro", async ({ browser }, info) => {
  test.setTimeout(240_000);
  const data = await seedRich(browser, "Lote1");
  const admin = await loginAdmin(browser);
  const base = `/api/admin/clients/${data.clientId}`;
  await apiOk(admin.page, "POST", `${base}/contents/${data.contents.published}/status`, { to: "ANALISADO" });
  const yesterday = new Date(Date.parse(`${today().iso}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  await withDb(async (db) => {
    await db.query("BEGIN");
    await db.query("SELECT set_config('app.system', 'on', true)");
    await db.query("UPDATE contents SET planned_on = $2 WHERE id = $1", [data.contents.approved, yesterday]);
    await db.query("COMMIT");
  });

  await admin.page.goto(`/admin/contents/${data.contents.published}?client=${data.clientId}`);
  const main = admin.page.getByRole("main");
  await expect(main.getByText("Publicado", { exact: true }).first()).toBeVisible();
  await expect(main.getByText("Analisado", { exact: true }).first()).toBeVisible();
  await admin.page.goto(`/admin/contents/${data.contents.approved}?client=${data.clientId}`);
  await expect(main.getByText("Publicação atrasada").first()).toBeVisible();
  await axe(admin.page, "conteudo atrasado");

  const title = `Roteiro para ajuste ${tag()}`;
  const script = await apiOk(admin.page, "POST", `${base}/scripts`, { title });
  await apiOk(admin.page, "POST", `${base}/scripts/${script.id}/status`, { to: "ENVIADO" });
  const owner = await loginAs(browser, data.owner.email, PASSWORD, { width: 360, height: 740, dark: true });
  await owner.page.goto(`/portal/scripts/${script.id}`);
  const card = owner.page.getByTestId("script-decision");
  await expect(card).toBeVisible();
  await expectNoHorizontalScroll(owner.page);
  await axe(owner.page, "decisao do roteiro no celular escuro");
  await owner.page.screenshot({ path: info.outputPath("roteiro-celular.png"), fullPage: true });
  await card.getByRole("button", { name: "Pedir ajuste" }).click();
  const dialog = owner.page.getByRole("dialog", { name: "Pedir ajuste" });
  await dialog.getByRole("textbox").fill("Comece falando da promoção de sexta.");
  await dialog.getByRole("button", { name: "Enviar pedido" }).click();
  await expect(owner.page.getByText("Você pediu um ajuste neste roteiro.")).toBeVisible();
  await expect(owner.page.getByTestId("script-decision")).toHaveCount(0);

  await admin.page.goto(`/admin/scripts/${script.id}?client=${data.clientId}`);
  await expect(admin.page.getByTestId("client-decision")).toContainText("O cliente pediu ajuste");
  await expect(admin.page.getByRole("button", { name: "Voltar para rascunho" })).toBeVisible();
  await admin.page.screenshot({ path: info.outputPath("roteiro-agencia.png"), fullPage: true });
  await admin.context.close();
  await owner.context.close();
});
