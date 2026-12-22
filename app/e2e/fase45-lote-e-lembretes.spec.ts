import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { addMemberRow, createClientRow, tag, withDb } from "./helpers/db";
import { loginAdmin, loginAs, makePerson, PASSWORD } from "./helpers/fase2";
import { expectNoHorizontalScroll, logoutViaUi } from "./helpers/ui";

// Spec 0006 no navegador: a agencia agenda, a tarefa dispara, o cliente ve no sino e ativa o push no aparelho. O servico de push
// do navegador e SIMULADO (o Chromium de teste nao fala com servico externo); o service worker registrado e o de verdade.

const SECRET = "segredo-de-teste-das-tarefas-agendadas-0001";

async function axe(page: Page, label: string) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  await page.waitForTimeout(400);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`), label).toEqual([]);
}

function fakePush(id: string) {
  const KEY = "e2e-push-endpoint";
  class FakeNotification {
    static permission = "default";
    static async requestPermission() {
      FakeNotification.permission = "granted";
      return "granted";
    }
  }
  FakeNotification.permission = localStorage.getItem(KEY) ? "granted" : "default";
  Object.defineProperty(window, "Notification", { value: FakeNotification, configurable: true });
  const make = (endpoint: string) => ({
    endpoint,
    toJSON: () => ({ endpoint, keys: { p256dh: "B" + "a".repeat(86), auth: "a".repeat(22) } }),
    unsubscribe: async () => {
      localStorage.removeItem(KEY);
      return true;
    },
  });
  const manager = {
    getSubscription: async () => {
      const endpoint = localStorage.getItem(KEY);
      return endpoint ? make(endpoint) : null;
    },
    subscribe: async () => {
      const endpoint = `https://fcm.googleapis.com/fcm/send/${id}`;
      localStorage.setItem(KEY, endpoint);
      return make(endpoint);
    },
  };
  Object.defineProperty(ServiceWorkerRegistration.prototype, "pushManager", { get: () => manager, configurable: true });
}

const devices = (userId: string) => withDb(async (db) => Number((await db.query("SELECT count(*) AS n FROM push_subscriptions WHERE user_id = $1", [userId])).rows[0].n));

test.describe.serial("lembretes agendados e push", () => {
  let clientId = "";
  let clientName = "";
  let ownerId = "";
  let ownerEmail = "";
  let ownerName = "";
  const title = `Gravar o video ${tag()}`;

  test.beforeAll(async () => {
    const suffix = tag();
    clientName = `Cliente Lembrete ${suffix}`;
    clientId = await createClientRow(clientName);
    ownerName = `Dona Lembrete ${suffix}`;
    const owner = await makePerson(ownerName);
    await addMemberRow(clientId, owner.id, "CLIENT_OWNER");
    ownerId = owner.id;
    ownerEmail = owner.email;
  });

  test("a agencia agenda e cancela pela tela", async ({ browser }) => {
    const { page, context } = await loginAdmin(browser);
    await page.goto(`/admin/reminders?client=${clientId}`);
    await expect(page.getByText("Nenhum lembrete agendado")).toBeVisible();
    const tomorrow = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    async function schedule(name: string) {
      await page.getByRole("button", { name: "Novo lembrete" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("Título").fill(name);
      await dialog.getByLabel("Mensagem (opcional)").fill("Ate sexta.");
      await dialog.getByLabel("Data").fill(tomorrow);
      await dialog.getByLabel("Hora").fill("09:30");
      await dialog.getByLabel("Ao tocar, abrir").selectOption("ROTEIROS");
      await axe(page, "formulario");
      await dialog.getByRole("button", { name: "Agendar" }).click();
      await expect(dialog).toBeHidden();
    }
    await schedule(title);
    // Spec 0011: enviar agora e ver quem recebeu.
    const nowTitle = `Enviar hoje ${tag()}`;
    await schedule(nowTitle);
    const card = page.getByTestId("reminder").filter({ hasText: nowTitle });
    await card.getByRole("button", { name: `Enviar agora ${nowTitle}` }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Enviar agora" }).click();
    await expect(page.getByText("Lembrete enviado.")).toBeVisible();
    await expect(card.getByTestId("reminder-deliveries")).toContainText("1 pessoa avisada, 0 abriram no sino");
    await card.getByText("Quem recebeu").click();
    await expect(card.getByTestId("reminder-deliveries")).toContainText(`${ownerName} · ainda não abriu`);
    await expectNoHorizontalScroll(page);
    await axe(page, "lembrete enviado");
    await schedule(`${title} extra`);
    const cards = page.getByTestId("reminder");
    // Sao tres: o agendado, o enviado agora e o extra (contar 2 so passava antes de a lista atualizar).
    await expect(cards).toHaveCount(3);
    await page.getByRole("button", { name: `Cancelar lembrete ${title} extra` }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Cancelar lembrete" }).click();
    await expect(cards.filter({ hasText: `${title} extra` })).toContainText("Cancelado");
    await axe(page, "lista");
    await page.setViewportSize({ width: 390, height: 844 });
    await expectNoHorizontalScroll(page);
    await context.close();
  });

  test("na hora marcada o aviso chega no sino do cliente", async ({ browser, request }) => {
    await withDb((db) => db.query("UPDATE scheduled_reminders SET next_run_at = now() - interval '1 minute' WHERE client_id = $1 AND status = 'AGENDADO'", [clientId]));
    const base = test.info().project.use.baseURL!;
    const run = await request.post("/api/internal/jobs/drain", { headers: { "x-job-secret": SECRET, origin: base }, data: {} });
    expect(run.status()).toBe(200);
    const { page, context } = await loginAs(browser, ownerEmail, PASSWORD);
    await page.getByRole("button", { name: /Notificações/ }).first().click();
    await expect(page.getByText(title, { exact: false }).first()).toBeVisible();
    await expect(page.getByText(`${title} extra`)).toHaveCount(0);
    await context.close();
  });

  test("o cliente ativa no aparelho, continua ativo ao recarregar e sair desliga", async ({ browser }) => {
    const { page, context } = await loginAs(browser, ownerEmail, PASSWORD);
    await context.addInitScript(fakePush, `e2e-${tag()}`);
    await page.goto("/portal/profile");
    const card = page.getByTestId("push-toggle");
    await card.getByRole("button", { name: "Ativar notificações" }).click();
    await expect(card.getByText("Ativadas neste aparelho.", { exact: false })).toBeVisible();
    expect(await devices(ownerId)).toBe(1);
    await axe(page, "perfil com push ativo");
    await page.reload();
    await expect(card.getByRole("button", { name: "Desativar neste aparelho" })).toBeVisible();
    await card.getByRole("button", { name: "Desativar neste aparelho" }).click();
    await expect(card.getByRole("button", { name: "Ativar notificações" })).toBeVisible();
    expect(await devices(ownerId)).toBe(0);
    await card.getByRole("button", { name: "Ativar notificações" }).click();
    await expect(card.getByRole("button", { name: "Desativar neste aparelho" })).toBeVisible();
    await logoutViaUi(page, ownerName);
    expect(await devices(ownerId)).toBe(0);
    await context.close();
  });
});
