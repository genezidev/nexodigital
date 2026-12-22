import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { addMemberRow, createClientRow, tag } from "./helpers/db";
import { apiOk, loginAdmin, loginAs, makePerson, PASSWORD, today } from "./helpers/fase2";

// Spec 0011, lote 3, no navegador: atualizar um numero publicando, reuniao com materiais vista pelo cliente e menu sem a
// central de links.

async function axe(page: Page, label: string) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  await page.waitForTimeout(400);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`), label).toEqual([]);
}

test("atualizar numero, materiais da reuniao e menu sem central de links", async ({ browser }) => {
  test.setTimeout(180_000);
  const suffix = tag();
  const clientId = await createClientRow(`Cliente Lote3 ${suffix}`);
  const owner = await makePerson(`Dona Lote3 ${suffix}`);
  await addMemberRow(clientId, owner.id, "CLIENT_OWNER");
  const { page, context } = await loginAdmin(browser);
  const base = `/api/admin/clients/${clientId}`;

  const account = await apiOk(page, "POST", `${base}/metric-accounts`, { network: "INSTAGRAM", handle: "@lote3" });
  await apiOk(page, "POST", `${base}/metrics`, { accountId: account.id, metricKey: "SEGUIDORES", origin: "NAO_INFORMADO", periodStart: today().iso, periodEnd: today().iso, value: 100, source: "Instagram" });
  await page.goto(`/admin/metrics?client=${clientId}`);
  await expect(page.getByRole("link", { name: "Central de links" })).toHaveCount(0);
  await page.getByRole("button", { name: /^Atualizar Seguidores/ }).click();
  const dialog = page.getByRole("dialog", { name: "Atualizar número" });
  await expect(dialog.getByLabel("Valor novo")).toHaveValue("100");
  await dialog.getByLabel("Valor novo").fill("150");
  await dialog.getByLabel("Publicar para o cliente agora (só este número)").check();
  await axe(page, "atualizar numero");
  await dialog.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("Número atualizado.")).toBeVisible();
  await page.getByText("Histórico").click();
  await expect(page.getByText(/rev\. 1: 100/)).toBeVisible();
  await axe(page, "indicadores com historico");

  const title = `Reuniao materiais ${suffix}`;
  await page.goto(`/admin/meetings?client=${clientId}`);
  await page.getByRole("button", { name: "Nova reunião" }).click();
  const m = page.getByRole("dialog", { name: "Nova reunião" });
  await m.getByLabel("Título").fill(title);
  await m.getByLabel("Data").fill(today().iso);
  await m.getByLabel("Hora").fill("23:00");
  await m.getByLabel("Links de materiais (opcional)").fill("https://docs.exemplo.com.br/pauta");
  await m.getByRole("button", { name: "Agendar" }).click();
  await page.getByRole("button", { name: `Compartilhar com o cliente ${title}` }).click();
  await expect(page.getByText("Reunião compartilhada com o cliente.")).toBeVisible();

  const client = await loginAs(browser, owner.email, PASSWORD);
  await client.page.goto("/portal/meetings");
  await expect(client.page.getByRole("link", { name: /Material 1: docs\.exemplo\.com\.br/ })).toHaveAttribute("href", "https://docs.exemplo.com.br/pauta");
  await expect(client.page.getByRole("link", { name: "Central de links" })).toHaveCount(0);
  await axe(client.page, "reuniao no portal");
  await client.context.close();
  await context.close();
});
