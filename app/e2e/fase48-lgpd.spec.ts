import { expect, test } from "@playwright/test";
import { addMemberRow, createClientRow, tag } from "./helpers/db";
import { loginAs, makePerson, PASSWORD } from "./helpers/fase2";

test("aviso de privacidade publico e copia dos proprios dados", async ({ browser }) => {
  const anon = await browser.newContext();
  const page = await anon.newPage();
  await page.goto("/login");
  await page.getByRole("link", { name: "Privacidade dos seus dados" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Privacidade dos seus dados");
  expect((await page.request.get("/api/me/export")).status()).toBe(401);

  const suffix = tag();
  const clientId = await createClientRow(`Cliente LGPD ${suffix}`);
  const owner = await makePerson(`Dona LGPD ${suffix}`);
  const other = await makePerson(`Outra LGPD ${suffix}`);
  await addMemberRow(clientId, owner.id, "CLIENT_OWNER");
  await addMemberRow(clientId, other.id, "CLIENT_COLLABORATOR");
  const client = await loginAs(browser, owner.email, PASSWORD);
  await client.page.goto("/portal/profile");
  await expect(client.page.getByRole("link", { name: "Baixar meus dados" })).toBeVisible();
  const res = await client.page.request.get("/api/me/export");
  expect(res.status()).toBe(200);
  expect(res.headers()["content-disposition"]).toContain("attachment");
  const text = await res.text();
  expect(text).toContain(owner.email);
  expect(text).toContain(`Cliente LGPD ${suffix}`);
  expect(text).not.toContain(other.email);
  expect(text).not.toMatch(/password|senha"|token|secret|p256dh/i);
  await client.context.close();
  await anon.close();
});
