import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { addMemberRow, createClientRow, tag } from "./helpers/db";
import { loginAdmin, loginAs, makePerson, PASSWORD } from "./helpers/fase2";
import { expectNoHorizontalScroll } from "./helpers/ui";

// Spec 0008 no navegador: a tarefa diaria cria o lembrete, o cliente ve no sino (celular, tema escuro) e abre a tela certa.

const SECRET = "segredo-de-teste-das-tarefas-agendadas-0001";

test("lembrete de reuniao amanha aparece no sino e leva as reunioes", async ({ browser, request }) => {
  const suffix = tag();
  const clientId = await createClientRow(`Cliente Pendencias ${suffix}`);
  const owner = await makePerson(`Dona Pendencias ${suffix}`);
  await addMemberRow(clientId, owner.id, "CLIENT_OWNER");
  const title = `Planejamento ${suffix}`;
  // amanha no fuso do cliente
  const tomorrow = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Maceio", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + 86_400_000));

  const agency = await loginAdmin(browser);
  const origin = test.info().project.use.baseURL!;
  const base = `/api/admin/clients/${clientId}/meetings`;
  const made = await agency.page.request.post(base, { headers: { origin }, data: { title, date: tomorrow, time: "10:00", timezone: "America/Maceio" } });
  expect(made.status()).toBe(201);
  const { id } = (await made.json()) as { id: string };
  expect((await agency.page.request.post(`${base}/${id}/visibility`, { headers: { origin }, data: { visibility: "COMPARTILHADO" } })).status()).toBe(200);
  await agency.context.close();

  const run = await request.post("/api/internal/jobs/daily", { headers: { "x-job-secret": SECRET, origin }, data: {} });
  expect(run.status()).toBe(200);

  const { page, context } = await loginAs(browser, owner.email, PASSWORD, { width: 390, dark: true });
  await page.getByRole("button", { name: /Notificações/ }).first().click();
  const item = page.getByText("Reunião amanhã").first();
  await expect(item).toBeVisible();
  await expectNoHorizontalScroll(page);
  await item.click();
  await page.waitForURL(/\/portal\/meetings/);
  await expect(page.getByTestId("meeting-card").filter({ hasText: title })).toBeVisible();
  // acessibilidade da tela de destino (o menu do sino aberto tem falhas anteriores, anotadas no roadmap)
  await page.waitForTimeout(400);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
  await context.close();
});
