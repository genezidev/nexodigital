import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { addMemberRow, createClientRow, tag, withDb } from "./helpers/db";
import { apiOk, loginAdmin, makePerson, today } from "./helpers/fase2";

// Spec 0011, lote 2, no navegador: o administrador exclui lembrete (um clique) e contrato enviado (digitando EXCLUIR).

async function axe(page: Page, label: string) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  await page.waitForTimeout(400);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`), label).toEqual([]);
}

const count = (sql: string, arg: string) => withDb(async (c) => Number((await c.query(sql, [arg])).rows[0].n));

test("excluir lembrete com um clique e contrato enviado digitando EXCLUIR", async ({ browser }) => {
  test.setTimeout(180_000);
  const suffix = tag();
  const clientId = await createClientRow(`Cliente Exclui ${suffix}`);
  const owner = await makePerson(`Dona Exclui ${suffix}`);
  await addMemberRow(clientId, owner.id, "CLIENT_OWNER");
  const { page, context } = await loginAdmin(browser);
  const base = `/api/admin/clients/${clientId}`;

  const reminderTitle = `Lembrete a excluir ${suffix}`;
  const reminder = await apiOk(page, "POST", `${base}/reminders`, { title: reminderTitle, message: null, date: today().iso, time: "23:00", target: "ROTEIROS", audience: "CLIENT_ALL", repeat: "NENHUMA" });
  await page.goto(`/admin/reminders?client=${clientId}`);
  const card = page.getByTestId("reminder").filter({ hasText: reminderTitle });
  await card.getByRole("button", { name: `Excluir o lembrete ${reminderTitle}` }).click();
  const dialog = page.getByRole("dialog", { name: "Excluir este lembrete?" });
  await expect(dialog.getByTestId("purge-preview")).toContainText("Lembretes: 1");
  await expect(dialog.getByLabel(/digite/i)).toHaveCount(0);
  await axe(page, "excluir lembrete");
  await dialog.getByRole("button", { name: "Excluir", exact: true }).click();
  await expect(page.getByTestId("reminder").filter({ hasText: reminderTitle })).toHaveCount(0);
  expect(await count("SELECT count(*) AS n FROM scheduled_reminders WHERE id = $1", String(reminder.id))).toBe(0);

  const contractTitle = `Contrato a excluir ${suffix}`;
  const contract = await apiOk(page, "POST", `${base}/contracts`, { title: contractTitle, documentUrl: "https://docs.exemplo.com.br/contrato" });
  await apiOk(page, "PATCH", `${base}/contracts/${contract.id}`, { status: "ENVIADO", visibility: "COMPARTILHADO" });
  await page.goto(`/admin/contracts?client=${clientId}`);
  await page.getByRole("button", { name: `Excluir o contrato ${contractTitle}` }).click();
  const d2 = page.getByRole("dialog", { name: "Excluir este contrato?" });
  await expect(d2.getByTestId("purge-preview")).toContainText("Contratos: 1");
  await axe(page, "excluir contrato");
  await d2.getByRole("button", { name: "Excluir", exact: true }).click();
  await expect(d2.getByRole("alert")).toContainText("EXCLUIR");
  expect(await count("SELECT count(*) AS n FROM contracts WHERE id = $1", String(contract.id))).toBe(1);
  await d2.getByLabel("Para confirmar, digite EXCLUIR").fill("EXCLUIR");
  await d2.getByRole("button", { name: "Excluir", exact: true }).click();
  await expect(page.getByText(contractTitle)).toHaveCount(0);
  expect(await count("SELECT count(*) AS n FROM contracts WHERE id = $1", String(contract.id))).toBe(0);
  await context.close();
});
