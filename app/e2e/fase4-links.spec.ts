import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { addMemberRow, createClientRow, tag } from "./helpers/db";
import { loginAdmin, loginAs, makePerson, PASSWORD } from "./helpers/fase2";

// Central de links no navegador (spec 0005, P2): a agencia cadastra pagina e botao, registra visitas e cliques (inclusive um
// periodo anterior para comparar), publica; o dono ve numero, taxa de cliques com denominador e comparacao valida; acessibilidade.

async function axe(page: Page, label: string) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`), label).toEqual([]);
}

async function registrar(page: Page, o: { metrica: "Visitas à página" | "Cliques"; botao?: string; inicio: string; fim: string; valor: string }) {
  await page.getByRole("button", { name: "Registrar número" }).click();
  const dlg = page.getByRole("dialog", { name: "Registrar número de links" });
  await dlg.getByLabel("Número", { exact: true }).selectOption({ label: o.metrica });
  if (o.botao) await dlg.getByLabel("Botão").selectOption({ label: o.botao });
  await dlg.getByLabel("Início do período").fill(o.inicio);
  await dlg.getByLabel("Fim do período").fill(o.fim);
  await dlg.getByLabel("Valor", { exact: true }).fill(o.valor);
  await dlg.getByLabel("Fonte").fill("Painel da ferramenta de links");
  await dlg.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(page.getByText("Número registrado como rascunho.").last()).toBeVisible(); // avisos de registros anteriores ainda podem estar na tela
}

test.describe.serial("fase 4: central de links", () => {
  let clientId: string;
  let ownerEmail = "";
  let collabEmail = "";

  test.beforeAll(async () => {
    const suffix = tag();
    clientId = await createClientRow(`Cliente Links ${suffix}`);
    const owner = await makePerson(`Dona Links ${suffix}`);
    const collab = await makePerson(`Colab Links ${suffix}`);
    await addMemberRow(clientId, owner.id, "CLIENT_OWNER");
    await addMemberRow(clientId, collab.id, "CLIENT_COLLABORATOR");
    ownerEmail = owner.email;
    collabEmail = collab.email;
  });

  test("agencia: cadastra pagina e botao (erro de endereco explicado), registra numeros e publica", async ({ browser }) => {
    const { page, context } = await loginAdmin(browser);
    await page.goto(`/admin/links?client=${clientId}`);
    await expect(page.getByText("Nenhuma página de links")).toBeVisible();

    await page.getByRole("button", { name: "Nova página" }).click();
    const pg = page.getByRole("dialog", { name: "Nova página de links" });
    await pg.getByLabel("Nome da página").fill("Bio do Instagram");
    await pg.getByLabel("Endereço da página").fill("http://inseguro.example");
    await pg.getByRole("button", { name: "Cadastrar página" }).click();
    await expect(pg.getByText(/Link recusado/)).toBeVisible();
    await pg.getByLabel("Endereço da página").fill("https://links.exemplo.com.br/clientee2e");
    await pg.getByRole("button", { name: "Cadastrar página" }).click();
    await expect(page.getByText("Página cadastrada.")).toBeVisible();

    await page.getByRole("button", { name: "Novo botão" }).click();
    const bt = page.getByRole("dialog", { name: "Novo botão" });
    await bt.getByLabel("Nome do botão").fill("WhatsApp");
    await bt.getByLabel("Destino do botão").fill("https://wa.me/5582999999999");
    await bt.getByLabel("utm_source").fill("instagram");
    await bt.getByRole("button", { name: "Cadastrar botão" }).click();
    await expect(page.getByText("Botão cadastrado.")).toBeVisible();

    await registrar(page, { metrica: "Visitas à página", inicio: "2026-09-01", fim: "2026-09-30", valor: "1.000" });
    await registrar(page, { metrica: "Visitas à página", inicio: "2026-10-01", fim: "2026-10-31", valor: "2.500" });
    await registrar(page, { metrica: "Cliques", inicio: "2026-10-01", fim: "2026-10-31", valor: "500" });
    await registrar(page, { metrica: "Cliques", botao: "WhatsApp", inicio: "2026-10-01", fim: "2026-10-31", valor: "120" });

    await expect(page.getByRole("table").getByText("Rascunho").first()).toBeVisible();
    await page.getByRole("button", { name: /Publicar para o cliente/ }).click();
    const pub = page.getByRole("dialog", { name: "Publicar números de links" });
    await pub.getByLabel("Períodos que terminam a partir de").fill("2026-09-01");
    await pub.getByLabel("até").fill("2026-10-31");
    await pub.getByRole("button", { name: "Publicar", exact: true }).click();
    await expect(page.getByText("Números de links publicados para o cliente.")).toBeVisible();
    await axe(page, "admin links");
    await context.close();
  });

  test("dono e colaborador veem numeros, variacao, taxa de cliques com denominador e o destino do botao", async ({ browser }) => {
    for (const email of [ownerEmail, collabEmail]) {
      const { page, context } = await loginAs(browser, email, PASSWORD);
      await page.goto("/portal/links");
      const visitas = page.getByTestId("link-figure").filter({ hasText: "Visitas à página" });
      await expect(visitas.getByTestId("link-value")).toHaveText("2.500");
      await expect(visitas.getByTestId("link-compare")).toContainText("+150%");
      await expect(page.getByTestId("link-rate")).toContainText("20%");
      await expect(page.getByTestId("link-rate")).toContainText("500 cliques ÷ 2.500 visitas");
      const botao = page.getByTestId("link-figure").filter({ hasText: "WhatsApp" });
      await expect(botao.getByTestId("link-value")).toHaveText("120");
      await expect(page.getByText(/UTM: instagram/)).toBeVisible();
      await expect(page.getByText("Atualizado em")).toBeVisible();
      await axe(page, `portal links ${email}`);
      await context.close();
    }
  });

  test("acessibilidade em celular, claro e escuro", async ({ browser }) => {
    for (const dark of [false, true]) {
      const { page, context } = await loginAs(browser, ownerEmail, PASSWORD, { width: 360, height: 800, dark });
      await page.goto("/portal/links");
      await expect(page.getByTestId("link-value").first()).toBeVisible();
      await axe(page, dark ? "celular escuro" : "celular claro");
      await context.close();
    }
  });
});
