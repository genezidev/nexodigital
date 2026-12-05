import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { addMemberRow, createClientRow, tag, withDb } from "./helpers/db";
import { loginAdmin, makePerson, today } from "./helpers/fase2";

// Fase 4.5, lote C: editar, duplicar e excluir plano; excluir assinatura e cliente de forma definitiva, vendo o que sai e digitando o nome.

async function axe(page: Page, label: string) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  await page.waitForTimeout(400);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`), label).toEqual([]);
}

const count = (sql: string, arg: string) => withDb(async (c) => Number((await c.query(sql, [arg])).rows[0].n));

test.describe.serial("fase 4.5 lote C: edicao e exclusao definitiva", () => {
  const suffix = tag();
  const planName = `Plano Lote C ${suffix}`;
  const code = `lote-c-${suffix}`;
  const clientName = `Cliente Sai ${suffix}`;
  let clientId = "";

  test.beforeAll(async () => {
    clientId = await createClientRow(clientName);
    const owner = await makePerson(`Dona Sai ${suffix}`);
    await addMemberRow(clientId, owner.id, "CLIENT_OWNER");
  });

  test("plano: criar, editar, duplicar; assinatura criada e excluida; a copia do plano e excluida", async ({ browser }) => {
    const { page, context } = await loginAdmin(browser);
    await page.goto("/admin/plans");
    await page.getByRole("button", { name: "Novo plano" }).first().click();
    let d = page.getByRole("dialog", { name: "Novo plano" });
    await d.getByLabel("Código do plano").fill(code);
    await d.getByLabel("Nome do plano").fill(planName);
    await d.getByLabel("Valor mensal (R$)").fill("100,00");
    await d.getByLabel("Escopo (o que está incluído)").fill("Escopo de teste");
    await d.getByRole("button", { name: "Criar plano" }).click();
    const row = page.getByRole("row").filter({ hasText: planName });
    await expect(row).toHaveCount(1);

    await row.getByRole("button", { name: "Editar" }).click();
    d = page.getByRole("dialog", { name: "Editar plano" });
    await expect(d.getByLabel("Código do plano")).toHaveCount(0);
    await d.getByLabel("Valor mensal (R$)").fill("250,00");
    await d.getByRole("button", { name: "Salvar alterações" }).click();
    await expect(row).toContainText("250,00");
    await expect(row).toContainText("v1"); // editar nao cria versao

    await row.getByRole("button", { name: "Duplicar" }).click();
    d = page.getByRole("dialog", { name: "Duplicar plano" });
    await expect(d.getByLabel("Nome do plano")).toHaveValue(`${planName} (cópia)`);
    await expect(d.getByLabel("Código do plano")).toHaveValue(`${code}-copia`);
    await d.getByRole("button", { name: "Criar cópia" }).click();
    await expect(page.getByRole("row").filter({ hasText: `${planName} (cópia)` })).toHaveCount(1);
    await axe(page, "catalogo de planos");

    // assinatura: criar e excluir
    await page.goto(`/admin/subscriptions?client=${clientId}`);
    await page.getByRole("button", { name: "Nova assinatura" }).first().click();
    d = page.getByRole("dialog", { name: "Nova assinatura" });
    const value = await d.locator("#sub-plan option", { hasText: planName }).first().getAttribute("value");
    await d.getByLabel("Plano").selectOption(value!);
    await d.getByLabel("Início da vigência").fill(today().first);
    await d.getByLabel("Dia de cobrança (1 a 28)").fill("10");
    await d.getByRole("button", { name: "Criar assinatura" }).click();
    await page.getByRole("button", { name: `Excluir a assinatura ${planName} v1` }).click();
    d = page.getByRole("dialog", { name: "Excluir esta assinatura de forma definitiva?" });
    await expect(d.getByTestId("purge-preview")).toContainText("Assinaturas: 1");
    await d.getByRole("textbox").fill("nome errado");
    await d.getByRole("button", { name: "Excluir definitivamente" }).click();
    await expect(d.getByText("O nome digitado não confere.")).toBeVisible();
    expect(await count("SELECT count(*) AS n FROM subscriptions WHERE client_id = $1", clientId)).toBe(1);
    await axe(page, "confirmacao de exclusao");
    await d.getByRole("textbox").fill(clientName);
    await d.getByRole("button", { name: "Excluir definitivamente" }).click();
    await expect(page.getByText("Este cliente ainda não tem assinatura")).toBeVisible();
    expect(await count("SELECT count(*) AS n FROM subscriptions WHERE client_id = $1", clientId)).toBe(0);

    // spec 0011: com uma versao nova, a antiga tambem ganha Excluir (so ela sai)
    await withDb(async (db) => {
      await db.query("BEGIN");
      await db.query("SELECT set_config('app.system', 'on', true)");
      await db.query("INSERT INTO service_plans SELECT (jsonb_populate_record(p, jsonb_build_object('id', gen_random_uuid(), 'version', 2))).* FROM service_plans p WHERE p.code = $1", [`${code}-copia`]);
      await db.query("COMMIT");
    });
    await page.goto("/admin/plans");
    await page.getByRole("button", { name: `Excluir a versão 1 do plano ${planName} (cópia)` }).click();
    d = page.getByRole("dialog", { name: "Excluir esta versão antiga do plano?" });
    await expect(d.getByTestId("purge-preview")).toBeVisible();
    await d.getByRole("textbox").fill(`${planName} (cópia)`);
    await d.getByRole("button", { name: "Excluir definitivamente" }).click();
    await expect(page.getByRole("row").filter({ hasText: `${planName} (cópia)` })).toHaveCount(1);

    // plano: excluir a copia
    await page.getByRole("button", { name: `Excluir o plano ${planName} (cópia)` }).click();
    d = page.getByRole("dialog", { name: "Excluir este plano de forma definitiva?" });
    await expect(d.getByTestId("purge-preview")).toBeVisible();
    await d.getByRole("textbox").fill(`${planName} (cópia)`);
    await d.getByRole("button", { name: "Excluir definitivamente" }).click();
    await expect(page.getByRole("row").filter({ hasText: `${planName} (cópia)` })).toHaveCount(0);
    await expect(row).toHaveCount(1);
    await context.close();
  });

  test("cliente: excluir definitivamente no celular volta para a lista sem ele", async ({ browser }) => {
    const { page, context } = await loginAdmin(browser, { width: 360, height: 740, dark: true });
    await page.goto(`/admin/clients/${clientId}`);
    await page.getByRole("button", { name: `Excluir cliente ${clientName} de forma definitiva` }).click();
    const d = page.getByRole("dialog", { name: "Excluir este cliente de forma definitiva?" });
    await expect(d.getByTestId("purge-preview")).toContainText("Contas de acesso apagadas: 1");
    await axe(page, "confirmacao no celular escuro");
    await d.getByRole("textbox").fill(clientName);
    await d.getByRole("button", { name: "Excluir definitivamente" }).click();
    await expect(page).toHaveURL(/\/admin\/clients$/);
    await expect(page.getByRole("heading", { level: 1, name: "Clientes" })).toBeVisible();
    await expect(page.getByRole("link", { name: clientName })).toHaveCount(0);
    expect(await count("SELECT count(*) AS n FROM clients WHERE id = $1", clientId)).toBe(0);
    await context.close();
  });
});
