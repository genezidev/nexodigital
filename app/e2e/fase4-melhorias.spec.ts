import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { addMemberRow, createClientRow, tag } from "./helpers/db";
import { loginAdmin, loginAs, makePerson, PASSWORD } from "./helpers/fase2";

// Melhorias no navegador (spec 0005, P3): a agencia registra, conclui com beneficio observado, anexa evidencia e compartilha;
// o dono ve esperado e observado em blocos separados; antes de compartilhar ele nao ve nada; acessibilidade.

async function axe(page: Page, label: string) {
  // Selos e botoes animam a cor por ~150 ms; medir o contraste no meio da animacao deu falso alerta (de novo com a maquina ocupada).
  // Espera todas as animacoes e transicoes terminarem, em vez de um tempo fixo.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  await page.waitForTimeout(400);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`), label).toEqual([]);
}

test.describe.serial("fase 4: melhorias", () => {
  let clientId: string;
  let ownerEmail = "";
  let collabEmail = "";
  const TITLE = "Reorganização dos destaques do perfil";

  test.beforeAll(async () => {
    const suffix = tag();
    clientId = await createClientRow(`Cliente Melhorias ${suffix}`);
    const owner = await makePerson(`Dona Melhorias ${suffix}`);
    const collab = await makePerson(`Colab Melhorias ${suffix}`);
    await addMemberRow(clientId, owner.id, "CLIENT_OWNER");
    await addMemberRow(clientId, collab.id, "CLIENT_COLLABORATOR");
    ownerEmail = owner.email;
    collabEmail = collab.email;
  });

  test("agencia: registra (erro de campo explicado), anexa evidencia, conclui com beneficio observado e compartilha", async ({ browser }) => {
    const { page, context } = await loginAdmin(browser);
    await page.goto(`/admin/improvements?client=${clientId}`);
    await expect(page.getByText("Nenhuma melhoria registrada")).toBeVisible();

    await page.getByRole("button", { name: "Nova melhoria" }).click();
    const nova = page.getByRole("dialog", { name: "Nova melhoria" });
    await nova.getByRole("button", { name: "Registrar", exact: true }).click();
    await expect(nova.getByText(/Informe o título/)).toBeVisible();
    await nova.getByLabel("Título").fill(TITLE);
    await nova.getByLabel("O que foi ou será feito").fill("Reordenamos os destaques para priorizar o contato.");
    await nova.getByLabel(/Benefício esperado/).fill("Mais cliques no contato.");
    await nova.getByLabel("Data").fill("2026-11-20");
    await nova.getByRole("button", { name: "Registrar", exact: true }).click();
    await expect(page.getByText("Melhoria registrada como interna e planejada.")).toBeVisible();
    const card = page.getByTestId("improvement-card").filter({ hasText: TITLE });
    await expect(card.getByText("Planejada")).toBeVisible();
    await expect(card.getByText("Interna")).toBeVisible();

    await card.getByRole("button", { name: /Evidência/ }).click();
    const ev = page.getByRole("dialog", { name: "Adicionar evidência" });
    await ev.getByLabel("Link").fill("http://golpe.example/x");
    await ev.getByRole("button", { name: "Adicionar" }).click();
    await expect(ev.getByText(/Link recusado/)).toBeVisible();
    await ev.getByLabel("Link").fill("https://exemplo.com.br/print-destaques");
    await ev.getByLabel("Nome (opcional)").fill("Print dos destaques");
    await ev.getByRole("button", { name: "Adicionar" }).click();
    await expect(page.getByText("Evidência adicionada.")).toBeVisible();

    await card.getByRole("button", { name: /Mudar situação/ }).click();
    const st = page.getByRole("dialog", { name: "Mudar situação" });
    await st.getByLabel("Nova situação").selectOption({ label: "Concluída" });
    await st.getByLabel(/Benefício observado/).fill("Os cliques no contato subiram no período.");
    await st.getByRole("button", { name: "Salvar situação" }).click();
    await expect(page.getByText("Situação atualizada.")).toBeVisible();
    await expect(card.getByText("Concluída", { exact: true }).first()).toBeVisible();
    await expect(card.getByText("Benefício observado")).toBeVisible();

    await card.getByRole("button", { name: /Compartilhar com o cliente/ }).click();
    await expect(page.getByText(/Compartilhada\. O cliente vê quando estiver concluída/)).toBeVisible();
    // o aviso aparece antes da tela atualizar; sem esperar o selo, o axe pode medir a cor no meio da transicao
    await expect(card.getByText("Compartilhada", { exact: true })).toBeVisible();
    await axe(page, "admin melhorias");
    await context.close();
  });

  test("dono e colaborador veem a melhoria concluida, com esperado e observado separados e a evidencia", async ({ browser }) => {
    for (const email of [ownerEmail, collabEmail]) {
      const { page, context } = await loginAs(browser, email, PASSWORD);
      await page.goto("/portal/improvements");
      const card = page.getByTestId("improvement-card").filter({ hasText: TITLE });
      await expect(card.getByRole("heading", { name: "Benefício esperado" })).toBeVisible();
      await expect(card.getByText("Mais cliques no contato.")).toBeVisible();
      await expect(card.getByRole("heading", { name: "Benefício observado" })).toBeVisible();
      await expect(card.getByText("Os cliques no contato subiram no período.")).toBeVisible();
      await expect(card.getByRole("link", { name: /Print dos destaques/ })).toHaveAttribute("href", "https://exemplo.com.br/print-destaques");
      await expect(page.getByRole("heading", { name: "Bônus", exact: true })).toBeVisible();
      await axe(page, `portal melhorias ${email}`);
      await context.close();
    }
  });

  test("o aviso chegou ao sino do dono e a tela passa na acessibilidade no celular, claro e escuro", async ({ browser }) => {
    for (const dark of [false, true]) {
      const { page, context } = await loginAs(browser, ownerEmail, PASSWORD, { width: 360, height: 800, dark });
      await page.goto("/portal/improvements");
      await expect(page.getByTestId("improvement-card").first()).toBeVisible();
      await axe(page, dark ? "celular escuro" : "celular claro");
      await context.close();
    }
    const { page, context } = await loginAs(browser, ownerEmail, PASSWORD);
    await page.goto("/portal");
    await page.getByRole("button", { name: /Avisos|notificações/i }).first().click();
    await expect(page.getByText("Nova melhoria concluída para você")).toBeVisible();
    await context.close();
  });
});
