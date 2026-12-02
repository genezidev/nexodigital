import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { addMemberRow, createClientRow, tag } from "./helpers/db";
import { loginAdmin, loginAs, makePerson, PASSWORD } from "./helpers/fase2";

// Indicadores no navegador (spec 0005, P1): a agencia cadastra o canal, importa um CSV com previa e erro explicado, publica;
// o dono ve o numero com comparacao valida (ou N/D com o motivo); o colaborador tambem; acessibilidade em claro, escuro e celular.

async function axe(page: Page, label: string) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`), label).toEqual([]);
}

const CSV_BAD = "metrica,inicio,fim,valor\nVisualizações,2026-09-01,2026-09-30,800\nVisualizações,2026-10-01,2026-10-31,1.200\nAlcance,31/02/2026,2026-10-31,5\n";
const CSV_OK = "metrica,inicio,fim,valor\nVisualizações,2026-09-01,2026-09-30,800\nVisualizações,2026-10-01,2026-10-31,1.200\nAlcance,2026-10-01,2026-10-31,\n";

test.describe.serial("fase 4: indicadores", () => {
  let clientId: string;
  let ownerEmail = "";
  let collabEmail = "";

  test.beforeAll(async () => {
    const suffix = tag();
    clientId = await createClientRow(`Cliente Indicadores ${suffix}`);
    const owner = await makePerson(`Dona Indicadores ${suffix}`);
    const collab = await makePerson(`Colab Indicadores ${suffix}`);
    await addMemberRow(clientId, owner.id, "CLIENT_OWNER");
    await addMemberRow(clientId, collab.id, "CLIENT_COLLABORATOR");
    ownerEmail = owner.email;
    collabEmail = collab.email;
  });

  test("agencia: cadastra o canal, importa com previa (erro explicado, depois arquivo certo) e publica", async ({ browser }) => {
    const { page, context } = await loginAdmin(browser);
    await page.goto(`/admin/metrics?client=${clientId}`);
    await expect(page.getByText("Nenhum canal cadastrado")).toBeVisible();
    await page.getByRole("button", { name: "Novo canal" }).click();
    const dlg = page.getByRole("dialog", { name: "Novo canal" });
    await dlg.getByRole("button", { name: "Cadastrar canal" }).click();
    await expect(dlg.getByText(/Informe o nome do canal/)).toBeVisible();
    await dlg.getByLabel("Nome do canal").fill("@clientee2e");
    await dlg.getByRole("button", { name: "Cadastrar canal" }).click();
    await expect(page.getByText("Canal cadastrado.")).toBeVisible();

    await expect(page.getByText("Nenhum número ainda")).toBeVisible();
    await page.getByRole("button", { name: "Importar CSV" }).click();
    const imp = page.getByRole("dialog", { name: "Importar CSV" });
    await imp.getByLabel("Arquivo CSV").setInputFiles({ name: "insights.csv", mimeType: "text/csv", buffer: Buffer.from(CSV_BAD) });
    await expect(imp.getByLabel("Coluna do valor")).toHaveValue("valor");
    await imp.getByRole("button", { name: "Ver prévia" }).click();
    await expect(imp.getByRole("alert").filter({ hasText: "1 linha(s) com erro" })).toBeVisible();
    await expect(imp.getByText(/Linha 4: Data de início inválida/)).toBeVisible();
    await expect(imp.getByRole("button", { name: "Confirmar importação" })).toBeDisabled();

    await imp.getByLabel("Arquivo CSV").setInputFiles({ name: "insights.csv", mimeType: "text/csv", buffer: Buffer.from(CSV_OK) });
    await imp.getByRole("button", { name: "Ver prévia" }).click();
    await expect(imp.getByText(/2 novas/)).toBeVisible();
    await expect(imp.getByText(/1 sem valor/)).toBeVisible();
    await imp.getByRole("button", { name: "Confirmar importação" }).click();
    await expect(page.getByText(/Importado: 2 novos/)).toBeVisible();

    await expect(page.getByRole("table").getByText("Rascunho").first()).toBeVisible();
    await expect(page.getByTestId("pending-publish-note")).toContainText("ainda estão como rascunho"); // explica por que o cliente ainda nao ve
    await page.getByRole("button", { name: /Publicar para o cliente/ }).click();
    const pub = page.getByRole("dialog", { name: "Publicar indicadores" });
    await pub.getByLabel("Períodos que terminam a partir de").fill("2026-09-01");
    await pub.getByLabel("até").fill("2026-10-31");
    await pub.getByRole("button", { name: "Publicar", exact: true }).click();
    await expect(page.getByText("Indicadores publicados para o cliente.")).toBeVisible();
    await axe(page, "admin indicadores");
    await context.close();
  });

  test("dono e colaborador veem o publicado com variacao; o numero ausente nao vira zero", async ({ browser }) => {
    for (const email of [ownerEmail, collabEmail]) {
      const { page, context } = await loginAs(browser, email, PASSWORD);
      await page.goto("/portal/metrics");
      const views = page.getByRole("listitem").filter({ hasText: "Visualizações" });
      await expect(views.getByTestId("metric-value")).toHaveText("1.200");
      await expect(views.getByTestId("metric-compare")).toContainText("+50%");
      await expect(page.getByRole("listitem").filter({ hasText: "Alcance" })).toHaveCount(0); // vazio = nao informado, sem cartao
      await expect(page.getByText("Atualizado em")).toBeVisible();
      await axe(page, `portal indicadores ${email}`);
      await context.close();
    }
  });

  test("acessibilidade em celular, claro e escuro", async ({ browser }) => {
    for (const dark of [false, true]) {
      const { page, context } = await loginAs(browser, ownerEmail, PASSWORD, { width: 360, height: 800, dark });
      await page.goto("/portal/metrics");
      await expect(page.getByTestId("metric-value").first()).toBeVisible();
      await axe(page, dark ? "celular escuro" : "celular claro");
      await context.close();
    }
  });
});
