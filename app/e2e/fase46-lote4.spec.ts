import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { addMemberRow, createClientRow, tag } from "./helpers/db";
import { apiOk, loginAdmin, loginAs, makePerson, PASSWORD, today } from "./helpers/fase2";
import { expectNoHorizontalScroll } from "./helpers/ui";

// Spec 0011, lote 4, no navegador: busca, paginas, grade e filtro por periodo.

async function axe(page: Page, label: string) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  await page.waitForTimeout(400);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`), label).toEqual([]);
}

test("busca, paginas, grade e periodo nas listas", async ({ browser }) => {
  test.setTimeout(180_000);
  const suffix = tag();
  const clientId = await createClientRow(`Cliente Lote4 ${suffix}`);
  const owner = await makePerson(`Dona Lote4 ${suffix}`);
  await addMemberRow(clientId, owner.id, "CLIENT_OWNER");
  const { page, context } = await loginAdmin(browser);
  const base = `/api/admin/clients/${clientId}`;
  const t = today();
  const nextYear = `${t.year + 1}-03-10`;

  for (let n = 1; n <= 13; n++) {
    await apiOk(page, "POST", `${base}/meetings`, { title: `Encontro ${n} ${suffix}`, date: n === 13 ? nextYear : t.iso, time: "23:00", timezone: "America/Maceio" });
  }
  await apiOk(page, "POST", `${base}/meetings`, { title: `Revisão anual ${suffix}`, date: nextYear, time: "09:00", timezone: "America/Maceio" });

  const titles = (p: Page) => p.getByTestId("meeting-card");
  await page.goto(`/admin/meetings?client=${clientId}`);
  await expect(page.getByText("Mostrando 1–12 de 14")).toBeVisible();
  await page.getByRole("link", { name: "Próxima" }).click();
  await expect(page.getByText("Mostrando 13–14 de 14")).toBeVisible();

  // Busca sem acento, mantendo o cliente escolhido.
  await page.getByLabel("Buscar").fill("revisao");
  await page.getByRole("button", { name: "Filtrar" }).click();
  await expect(page.getByText("Mostrando 1–1 de 1")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`client=${clientId}`));
  await page.getByRole("link", { name: "Limpar busca" }).click();
  await expect(page.getByText("Mostrando 1–12 de 14")).toBeVisible();

  // Periodo: mes atual, datas e nada.
  await page.getByRole("link", { name: "Este mês" }).click();
  await expect(page.getByText("Mostrando 1–12 de 12")).toBeVisible();
  await page.getByLabel("De", { exact: true }).fill(nextYear);
  await page.getByLabel("Até", { exact: true }).fill(nextYear);
  await page.getByRole("button", { name: "Ver datas" }).click();
  await expect(page.getByText("Mostrando 1–2 de 2")).toBeVisible();
  await page.getByRole("link", { name: "Grade" }).click();
  await expect(page.getByRole("link", { name: "Grade" })).toHaveAttribute("aria-current", "true");
  await expect(titles(page)).toHaveCount(2);
  await expect(page).toHaveURL(new RegExp(`de=${nextYear}`));
  await axe(page, "reunioes em grade com periodo");
  await page.getByRole("link", { name: "Mês passado" }).click();
  await expect(page.getByText("Nada encontrado")).toBeVisible();

  // Indicadores: o periodo esconde o numero de outro mes e a comparacao continua.
  const account = await apiOk(page, "POST", `${base}/metric-accounts`, { network: "INSTAGRAM", handle: "@lote4" });
  for (const [date, value] of [["2025-01-15", 100], [t.iso, 150]] as const) {
    await apiOk(page, "POST", `${base}/metrics`, { accountId: account.id, metricKey: "SEGUIDORES", origin: "NAO_INFORMADO", periodStart: date, periodEnd: date, value, source: "Instagram" });
  }
  await page.goto(`/admin/metrics?client=${clientId}&mes=2025-01`);
  await expect(page.getByRole("cell", { name: "15/01/2025" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "150", exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: "Este mês" }).click();
  await expect(page.getByRole("cell", { name: "150", exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "15/01/2025" })).toHaveCount(0);
  await axe(page, "indicadores com periodo");

  // Auditoria e telas restantes abrem com o filtro, sem erro.
  await page.goto("/admin/audit?mes=2001-01");
  await expect(page.getByText("Nada neste período")).toBeVisible();
  for (const path of ["reports", "contracts", "reminders", "improvements", "finance"]) {
    await page.goto(`/admin/${path}?client=${clientId}&mes=2025-01&q=x&view=grade`);
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.getByText("Algo deu errado")).toHaveCount(0);
  }

  // Cliente no celular: mesma busca e periodo, sem rolagem lateral.
  const client = await loginAs(browser, owner.email, PASSWORD);
  await client.page.setViewportSize({ width: 375, height: 800 });
  for (const path of ["meetings", "reports", "contracts", "improvements", "finance", "metrics"]) {
    await client.page.goto(`/portal/${path}?mes=2025-01&view=grade`);
    await expect(client.page.locator("h1")).toBeVisible();
    await expectNoHorizontalScroll(client.page);
  }
  await client.page.goto("/portal/finance");
  await expect(client.page.getByLabel("Buscar cobrança")).toBeVisible();
  await axe(client.page, "financeiro do portal no celular");
  await client.context.close();
  await context.close();
});
