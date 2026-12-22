import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { withDb } from "./helpers/db";
import { apiOk, loginAdmin, seedRich, today } from "./helpers/fase2";

// Spec 0012, entregas B e C, no navegador: aprovar por prazo, excluir peca e Meus posts no painel da agencia.

async function axe(page: Page, label: string) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  await page.waitForTimeout(400);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`), label).toEqual([]);
}

test("aprovar por prazo, excluir conteudo e ver Meus posts como a agencia", async ({ browser }) => {
  test.setTimeout(240_000);
  const rich = await seedRich(browser, "PrazoBC");
  const { page, context } = await loginAdmin(browser);
  const base = `/api/admin/clients/${rich.clientId}`;
  const cycles = await apiOk(page, "GET", `${base}/cycles`);
  const cycleId = (cycles.items as { id: string }[])[0].id;
  const title = "Peca sem resposta";
  const id = (await apiOk(page, "POST", `${base}/contents`, { cycleId, title, format: "ARTE", plannedOn: today().dayIso(15) })).id as string;
  await apiOk(page, "POST", `${base}/contents/${id}/status`, { to: "EM_PRODUCAO" });
  await apiOk(page, "PUT", `${base}/contents/${id}/material`, { caption: "Legenda ficticia" });
  await apiOk(page, "PUT", `${base}/contents/${id}/visibility`, { visibility: "COMPARTILHADO" });
  await apiOk(page, "POST", `${base}/contents/${id}/send`, {});

  await page.goto(`/admin/contents/${id}?client=${rich.clientId}`);
  await expect(page.getByRole("button", { name: /^Aprovar por prazo/ })).toHaveCount(0);
  // Envelhece o envio (o banco de teste e descartavel).
  await withDb(async (db) => {
    await db.query("ALTER TABLE content_versions DISABLE TRIGGER content_versions_guard");
    await db.query("UPDATE content_versions SET sent_at = now() - interval '10 days' WHERE content_id = $1", [id]);
    await db.query("ALTER TABLE content_versions ENABLE ALWAYS TRIGGER content_versions_guard");
  });
  await page.reload();
  await page.getByRole("button", { name: /^Aprovar por prazo/ }).click();
  const dialog = page.getByRole("dialog", { name: "Aprovar por falta de resposta?" });
  await axe(page, "aprovar por prazo");
  await dialog.getByRole("button", { name: "Aprovar", exact: true }).click();
  await expect(page.getByText("Aprovada por prazo (sem resposta do cliente)")).toBeVisible();

  await page.getByRole("button", { name: `Excluir o conteúdo ${title}` }).click();
  const del = page.getByRole("dialog", { name: "Excluir este conteúdo?" });
  await expect(del.getByTestId("purge-preview")).toBeVisible();
  await axe(page, "excluir conteudo");
  await del.getByRole("button", { name: "Excluir", exact: true }).click();
  await expect(page.getByText("Conteúdo excluído.")).toBeVisible();
  await expect(page.getByRole("link", { name: title })).toHaveCount(0);

  await apiOk(page, "POST", `${base}/published-posts`, { cycleId, title: "Post bonus ficticio", publicationUrl: "https://www.instagram.com/p/bonusbc/", publishedOn: today().first, format: "ARTE", channel: "INSTAGRAM" });
  await page.goto(`/admin/posts?client=${rich.clientId}`);
  const bonus = page.getByTestId("post-card").filter({ hasText: "Post bonus ficticio" });
  await expect(bonus).toContainText("Bônus");
  await axe(page, "meus posts da agencia em lista");
  await page.getByLabel("Tipo").selectOption("pacote");
  await page.getByRole("button", { name: "Filtrar" }).click();
  await expect(page).toHaveURL(/tipo=pacote/);
  await expect(bonus).toHaveCount(0);
  await page.goto(`/admin/posts?client=${rich.clientId}&view=cards`);
  await expect(bonus).toContainText("Bônus");
  await axe(page, "meus posts em cards");
  await context.close();
});
