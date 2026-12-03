import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { addMemberRow, createClientRow, tag } from "./helpers/db";
import { loginAs, makePerson, PASSWORD } from "./helpers/fase2";
import { expectNoHorizontalScroll } from "./helpers/ui";

// Fase 4.5, lote E: aplicativo instalavel. Manifesto publico, cartao no inicio do portal (com o passo a passo do iPhone), botao de
// instalar quando o navegador oferece, dispensar lembrado, e nada de cartao quando ja esta aberto como aplicativo.

const IPHONE = {
  userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
  width: 390,
  height: 844,
};

async function axe(page: Page, label: string) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  await page.waitForTimeout(400);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`), label).toEqual([]);
}

test.describe.serial("fase 4.5 lote E: aplicativo instalavel", () => {
  let email = "";

  test.beforeAll(async () => {
    const suffix = tag();
    const id = await createClientRow(`Cliente App ${suffix}`);
    const owner = await makePerson(`Dona App ${suffix}`);
    await addMemberRow(id, owner.id, "CLIENT_OWNER");
    email = owner.email;
  });

  test("manifesto e icones respondem sem sessao", async ({ page, request }) => {
    await page.goto("/login");
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest");
    const response = await request.get("/manifest.webmanifest");
    expect(response.status()).toBe(200);
    const manifest = (await response.json()) as { display: string; start_url: string; icons: { src: string }[] };
    expect(manifest.display).toBe("standalone");
    expect(manifest.start_url).toBe("/");
    expect(manifest.icons.length).toBe(3);
    for (const icon of manifest.icons) {
      const image = await request.get(icon.src);
      expect(image.status(), icon.src).toBe(200);
      expect(image.headers()["content-type"]).toBe("image/png");
    }
  });

  test("iPhone: o inicio mostra o passo a passo, dispensar e lembrado e o perfil continua ensinando", async ({ browser }) => {
    const { page, context } = await loginAs(browser, email, PASSWORD, IPHONE);
    const card = page.getByTestId("install-app");
    await expect(card).toBeVisible();
    await card.getByRole("button", { name: "Ver passo a passo no iPhone" }).click();
    await expect(card.getByText("Adicionar à Tela de Início")).toBeVisible();
    await expectNoHorizontalScroll(page);
    await axe(page, "inicio com o passo a passo");
    await card.getByRole("button", { name: "Agora não" }).click();
    await expect(card).toBeHidden();
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByTestId("install-app")).toHaveCount(0);
    await page.goto("/portal/profile");
    await expect(page.getByTestId("install-app").getByText("Adicionar à Tela de Início")).toBeVisible();
    await axe(page, "perfil");
    await context.close();
  });

  test("quando o navegador oferece, o botao abre a instalacao", async ({ browser }) => {
    const { page, context } = await loginAs(browser, email, PASSWORD);
    // No computador sem oferta do navegador o inicio nao mostra o cartao.
    await expect(page.getByTestId("plan-progress").or(page.getByRole("heading", { level: 1 })).first()).toBeVisible();
    await expect(page.getByTestId("install-app")).toHaveCount(0);
    await page.evaluate(() => {
      const event = new Event("beforeinstallprompt", { cancelable: true });
      Object.assign(event, {
        prompt: async () => {
          document.body.dataset.installPrompted = "sim";
        },
        userChoice: Promise.resolve({ outcome: "dismissed" }),
      });
      window.dispatchEvent(event);
    });
    await page.getByTestId("install-app").getByRole("button", { name: "Instalar aplicativo" }).click();
    await expect(page.locator("body")).toHaveAttribute("data-install-prompted", "sim");
    await context.close();
  });

  test("aberto como aplicativo, o inicio nao mostra o cartao", async ({ browser }) => {
    const { page, context } = await loginAs(browser, email, PASSWORD, IPHONE);
    await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { get: () => true }));
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByTestId("install-app")).toHaveCount(0);
    await page.goto("/portal/profile");
    await expect(page.getByTestId("install-app").getByText("Você já está usando a Nexo como aplicativo neste aparelho.")).toBeVisible();
    await context.close();
  });
});
