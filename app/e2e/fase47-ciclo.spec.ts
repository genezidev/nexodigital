import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { createClientRow, tag } from "./helpers/db";
import { apiOk, loginAdmin, today } from "./helpers/fase2";

// Spec 0012, entrega A, no navegador: conteudos por ciclo (lembrado), periodo ajustavel e melhorias por ciclo.

async function axe(page: Page, label: string) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  await page.waitForTimeout(400);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`), label).toEqual([]);
}

test("conteudos e melhorias por ciclo, com periodo da mensalidade", async ({ browser }) => {
  test.setTimeout(180_000);
  const suffix = tag();
  const clientId = await createClientRow(`Cliente Ciclo ${suffix}`);
  const { page, context } = await loginAdmin(browser);
  const base = `/api/admin/clients/${clientId}`;
  const plan = await apiOk(page, "POST", "/api/admin/plans", { code: `ciclo-${suffix}`.toLowerCase(), name: `Plano ciclo ${suffix}`, monthlyAmountCents: 100000, monthlyQuota: 8, revisionsPerPiece: 1, approvalDeadlineBusinessDays: 3, scope: "Escopo ficticio" });
  // Mensalidade que comeca no dia 10 do mes corrente.
  const [year, month] = today().iso.split("-").map(Number);
  const mm = (m: number) => String(((m - 1) % 12) + 1).padStart(2, "0");
  const sub = await apiOk(page, "POST", `${base}/subscriptions`, { planId: plan.id, startsOn: `${year}-${mm(month)}-10`, billingDay: 10 });
  const nextYear = month === 12 ? year + 1 : year;
  const first = await apiOk(page, "POST", `${base}/cycles`, { subscriptionId: sub.id, year, month });
  const second = await apiOk(page, "POST", `${base}/cycles`, { subscriptionId: sub.id, year: nextYear, month: (month % 12) + 1 });
  // Peca no mes seguinte, mas ainda no periodo do primeiro ciclo.
  await apiOk(page, "POST", `${base}/contents`, { cycleId: first.id, title: `Primeira ${suffix}`, format: "ARTE", plannedOn: `${nextYear}-${mm(month + 1)}-02` });
  await apiOk(page, "POST", `${base}/contents`, { cycleId: second.id, title: `Segunda ${suffix}`, format: "ARTE", plannedOn: `${nextYear}-${mm(month + 1)}-15` });

  await page.goto(`/admin/contents?client=${clientId}`);
  const picker = page.getByLabel("Ciclo", { exact: true });
  await picker.selectOption(String(first.id));
  await expect(page.getByRole("link", { name: `Primeira ${suffix}` })).toBeVisible();
  await expect(page.getByRole("link", { name: `Segunda ${suffix}` })).toHaveCount(0);
  await picker.selectOption(String(second.id));
  await expect(page.getByRole("link", { name: `Segunda ${suffix}` })).toBeVisible();
  await page.goto(`/admin/contents?client=${clientId}`);
  await expect(picker).toHaveValue(String(second.id));
  await picker.selectOption("todos");
  await expect(page.getByRole("link", { name: `Primeira ${suffix}` })).toBeVisible();
  await expect(page.getByRole("link", { name: `Segunda ${suffix}` })).toBeVisible();
  await axe(page, "conteudos por ciclo");

  await page.goto(`/admin/subscriptions?client=${clientId}`);
  await page.getByRole("button", { name: /^Período de / }).first().click();
  const dialog = page.getByRole("dialog", { name: "Período do ciclo" });
  await axe(page, "periodo do ciclo");
  await dialog.getByRole("button", { name: "Salvar período" }).click();
  await expect(page.getByText("Período do ciclo atualizado.")).toBeVisible();

  await apiOk(page, "POST", `${base}/improvements`, { category: "BONUS", title: `Melhoria ${suffix}`, description: "Descricao ficticia", expectedBenefit: null, occurredOn: `${year}-${mm(month)}-12` });
  await page.goto(`/admin/improvements?client=${clientId}`);
  await picker.selectOption(String(first.id));
  await expect(page.getByText(`Melhoria ${suffix}`, { exact: true }).first()).toBeVisible();
  await picker.selectOption(String(second.id));
  await expect(page.getByText("Nenhuma melhoria neste ciclo")).toBeVisible();
  await axe(page, "melhorias por ciclo");
  await context.close();
});
