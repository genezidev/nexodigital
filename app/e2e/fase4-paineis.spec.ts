import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { addMemberRow, createClientRow, tag } from "./helpers/db";
import { loginAdmin, loginAs, makePerson, PASSWORD } from "./helpers/fase2";

// Paineis no navegador (spec 0005, P6): o cliente ve o painel vazio sem numero inventado; depois que a agencia compartilha uma
// reuniao futura, ela aparece como "Proxima reuniao"; o painel da agencia lista a pendencia; acessibilidade em claro, escuro e celular.

async function axe(page: Page, label: string) {
  // Selos e botoes animam a cor por ~150 ms; medir o contraste no meio da animacao deu falso alerta (de novo com a maquina ocupada).
  // Espera todas as animacoes e transicoes terminarem, em vez de um tempo fixo.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  await page.waitForTimeout(400);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`), label).toEqual([]);
}

test.describe.serial("fase 4: paineis", () => {
  let clientId: string;
  let clientName = "";
  let ownerEmail = "";
  let collabEmail = "";
  const TITLE = "Reunião de planejamento do painel";

  test.beforeAll(async () => {
    const suffix = tag();
    clientName = `Cliente Painel ${suffix}`;
    clientId = await createClientRow(clientName);
    const owner = await makePerson(`Dona Painel ${suffix}`);
    const collab = await makePerson(`Colab Painel ${suffix}`);
    await addMemberRow(clientId, owner.id, "CLIENT_OWNER");
    await addMemberRow(clientId, collab.id, "CLIENT_COLLABORATOR");
    ownerEmail = owner.email;
    collabEmail = collab.email;
  });

  test("painel do cliente vazio: dado ausente e dito, nada de zero inventado, sem proxima reuniao", async ({ browser }) => {
    const { page, context } = await loginAs(browser, ownerEmail, PASSWORD);
    await page.goto("/portal");
    await expect(page.getByTestId("client-actions").getByText("Nada pendente com você no momento.")).toBeVisible();
    await expect(page.getByTestId("next-meeting").getByText("Nenhuma reunião marcada com você por enquanto.")).toBeVisible();
    await expect(page.getByTestId("metrics-preview").getByText("Sem dado publicado")).toBeVisible();
    await expect(page.getByTestId("recent-improvements").getByText("Nenhuma melhoria compartilhada ainda.")).toBeVisible();
    await axe(page, "painel do cliente vazio");
    await context.close();
  });

  test("a agencia agenda e compartilha uma reuniao futura; o painel da agencia lista a pendencia da semana", async ({ browser }) => {
    const { page, context } = await loginAdmin(browser);
    await page.goto(`/admin/meetings?client=${clientId}`);
    await page.getByRole("button", { name: "Nova reunião" }).click();
    const nova = page.getByRole("dialog", { name: "Nova reunião" });
    const soon = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    await nova.getByLabel("Título").fill(TITLE);
    await nova.getByLabel("Data").fill(soon);
    await nova.getByLabel("Hora").fill("15:00");
    await nova.getByRole("button", { name: "Agendar", exact: true }).click();
    await expect(page.getByText("Reunião agendada como interna.")).toBeVisible();
    const card = page.getByTestId("meeting-card").filter({ hasText: TITLE });
    await card.getByRole("button", { name: /Compartilhar com o cliente/ }).click();
    await expect(page.getByText("Reunião compartilhada com o cliente.")).toBeVisible();

    await page.goto("/admin");
    const row = page.getByTestId("pending-client").filter({ hasText: clientName });
    await expect(row.getByText("Reuniões na semana: 1")).toBeVisible();
    await axe(page, "painel da agencia");
    await context.close();
  });

  test("dono e colaborador veem a proxima reuniao no painel; colaborador sem cobranca; acessibilidade no celular, claro e escuro", async ({ browser }) => {
    for (const email of [ownerEmail, collabEmail]) {
      const { page, context } = await loginAs(browser, email, PASSWORD);
      await page.goto("/portal");
      await expect(page.getByTestId("next-meeting").getByText(TITLE)).toBeVisible();
      await expect(page.getByTestId("client-actions").getByText(/Cobrança/)).toHaveCount(0);
      await axe(page, `painel ${email}`);
      await context.close();
    }
    for (const dark of [false, true]) {
      const { page, context } = await loginAs(browser, ownerEmail, PASSWORD, { width: 360, height: 800, dark });
      await page.goto("/portal");
      await expect(page.getByTestId("next-meeting")).toBeVisible();
      await axe(page, dark ? "celular escuro" : "celular claro");
      await context.close();
    }
  });
});
