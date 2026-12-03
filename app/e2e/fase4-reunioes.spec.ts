import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { addMemberRow, createClientRow, tag } from "./helpers/db";
import { loginAdmin, loginAs, makePerson, PASSWORD } from "./helpers/fase2";

// Reunioes no navegador (spec 0005, P4): a agencia agenda, realiza com ata, registra decisao e tarefas e compartilha; o dono ve a
// ata, a decisao e so a tarefa dele; antes de compartilhar ele nao ve nada; acessibilidade.

async function axe(page: Page, label: string) {
  // Selos e botoes animam a cor por ~150 ms; medir o contraste no meio da animacao deu falso alerta (de novo com a maquina ocupada).
  // Espera todas as animacoes e transicoes terminarem, em vez de um tempo fixo.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  await page.waitForTimeout(400);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`), label).toEqual([]);
}

test.describe.serial("fase 4: reunioes", () => {
  let clientId: string;
  let ownerEmail = "";
  let collabEmail = "";
  const TITLE = "Alinhamento de dezembro";

  test.beforeAll(async () => {
    const suffix = tag();
    clientId = await createClientRow(`Cliente Reunioes ${suffix}`);
    const owner = await makePerson(`Dona Reunioes ${suffix}`);
    const collab = await makePerson(`Colab Reunioes ${suffix}`);
    await addMemberRow(clientId, owner.id, "CLIENT_OWNER");
    await addMemberRow(clientId, collab.id, "CLIENT_COLLABORATOR");
    ownerEmail = owner.email;
    collabEmail = collab.email;
  });

  test("agencia: agenda (erro de campo explicado), realiza com ata, registra decisao e tarefas e compartilha", async ({ browser }) => {
    const { page, context } = await loginAdmin(browser);
    await page.goto(`/admin/meetings?client=${clientId}`);
    await expect(page.getByText("Nenhuma reunião registrada")).toBeVisible();

    await page.getByRole("button", { name: "Nova reunião" }).click();
    const nova = page.getByRole("dialog", { name: "Nova reunião" });
    await nova.getByRole("button", { name: "Agendar", exact: true }).click();
    await expect(nova.getByText(/Informe o título/)).toBeVisible();
    await nova.getByLabel("Título").fill(TITLE);
    await nova.getByLabel("Data").fill("2026-11-10");
    await nova.getByLabel("Hora").fill("14:30");
    await nova.getByLabel(/Participantes/).fill("Ana\nBruno");
    await nova.getByLabel(/Pauta/).fill("Resultados de novembro e plano de dezembro.");
    await nova.getByRole("button", { name: "Agendar", exact: true }).click();
    await expect(page.getByText("Reunião agendada como interna.")).toBeVisible();
    const card = page.getByTestId("meeting-card").filter({ hasText: TITLE });
    await expect(card.getByText("Agendada")).toBeVisible();
    await expect(card.getByText(/10\/11\/2026 às 14:30 \(America\/Maceio\)/)).toBeVisible();

    await card.getByRole("button", { name: /Mudar situação/ }).click();
    const st = page.getByRole("dialog", { name: "Mudar situação da reunião" });
    await st.getByLabel("Nova situação").selectOption({ label: "Realizada" });
    await st.getByLabel(/Ata/).fill("Aprovamos o plano de dezembro.");
    await st.getByRole("button", { name: "Salvar situação" }).click();
    await expect(page.getByText("Situação atualizada.")).toBeVisible();
    await expect(card.getByRole("heading", { name: "Ata" })).toBeVisible();

    await card.getByRole("button", { name: /Decisão/ }).click();
    const dec = page.getByRole("dialog", { name: "Registrar decisão" });
    await dec.getByRole("textbox", { name: "Decisão", exact: true }).fill("Publicar três reels por semana.");
    await dec.getByRole("button", { name: "Registrar", exact: true }).click();
    await expect(page.getByText("Decisão registrada.")).toBeVisible();

    await card.getByRole("button", { name: /Tarefa/ }).click();
    const t1 = page.getByRole("dialog", { name: "Nova tarefa" });
    await t1.getByRole("textbox", { name: "Tarefa", exact: true }).fill("Enviar as fotos do espaço");
    await t1.getByLabel("Lado do responsável").selectOption({ label: "Cliente" });
    await t1.getByLabel(/Prazo/).fill("2026-12-20");
    await t1.getByRole("button", { name: "Criar tarefa" }).click();
    await expect(page.getByText("Tarefa criada.").last()).toBeVisible();

    await card.getByRole("button", { name: /Tarefa/ }).click();
    const t2 = page.getByRole("dialog", { name: "Nova tarefa" });
    await t2.getByRole("textbox", { name: "Tarefa", exact: true }).fill("Montar o calendário interno");
    await t2.getByRole("button", { name: "Criar tarefa" }).click();
    await expect(page.getByText("Tarefa criada.").last()).toBeVisible();

    await card.getByRole("button", { name: /Compartilhar com o cliente/ }).click();
    await expect(page.getByText("Reunião compartilhada com o cliente.")).toBeVisible();
    // o aviso aparece antes da tela atualizar; sem esperar o selo, o axe pode medir a cor no meio da transicao
    await expect(card.getByText("Compartilhada", { exact: true })).toBeVisible();
    await axe(page, "admin reunioes");
    await context.close();
  });

  test("dono e colaborador veem a ata, a decisao e so a tarefa do cliente", async ({ browser }) => {
    for (const email of [ownerEmail, collabEmail]) {
      const { page, context } = await loginAs(browser, email, PASSWORD);
      await page.goto("/portal/meetings");
      const card = page.getByTestId("meeting-card").filter({ hasText: TITLE });
      await expect(card.getByText("Aprovamos o plano de dezembro.")).toBeVisible();
      await expect(card.getByText("Publicar três reels por semana.")).toBeVisible();
      await expect(card.getByText("Enviar as fotos do espaço")).toBeVisible();
      await expect(card.getByText("Montar o calendário interno")).toHaveCount(0);
      await expect(page.getByRole("button", { name: /Concluir|Editar|Compartilhar/ })).toHaveCount(0);
      await axe(page, `portal reunioes ${email}`);
      await context.close();
    }
  });

  test("o aviso chegou ao sino do dono e a tela passa na acessibilidade no celular, claro e escuro", async ({ browser }) => {
    for (const dark of [false, true]) {
      const { page, context } = await loginAs(browser, ownerEmail, PASSWORD, { width: 360, height: 800, dark });
      await page.goto("/portal/meetings");
      await expect(page.getByTestId("meeting-card").first()).toBeVisible();
      await axe(page, dark ? "celular escuro" : "celular claro");
      await context.close();
    }
    const { page, context } = await loginAs(browser, ownerEmail, PASSWORD);
    await page.goto("/portal");
    await page.getByRole("button", { name: /Avisos|notificações/i }).first().click();
    await expect(page.getByText("Reunião compartilhada com você")).toBeVisible();
    await context.close();
  });
});
