import { expect, test, type Page } from "@playwright/test";
import { addMemberRow, createClientRow, tag } from "./helpers/db";
import { apiOk, loginAdmin, loginAs, makePerson, PASSWORD } from "./helpers/fase2";

// Politica de conteudo (CSP): as telas funcionam sem nenhum bloqueio, e o que e de fora fica barrado.

async function watch(page: Page, found: string[]) {
  await page.exposeFunction("cspViolation", (v: string) => found.push(v));
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => (window as unknown as { cspViolation: (v: string) => void }).cspViolation(`${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}:${e.columnNumber}`));
  });
}

test("telas sem bloqueio pela CSP e endereco de fora barrado", async ({ browser }) => {
  test.setTimeout(180_000);
  const suffix = tag();
  const clientId = await createClientRow(`Cliente CSP ${suffix}`);
  const owner = await makePerson(`Dona CSP ${suffix}`);
  await addMemberRow(clientId, owner.id, "CLIENT_OWNER");
  const { page, context } = await loginAdmin(browser);
  await apiOk(page, "POST", `/api/admin/clients/${clientId}/ideas`, { url: `https://www.instagram.com/p/csp${suffix}00/`, title: "Ideia CSP", format: "REEL" });

  const found: string[] = [];
  await watch(page, found);
  const response = await page.goto("/admin");
  expect(response?.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  for (const path of ["clients", "meetings", "metrics", "contents", "ideas", "posts", "calendar", "contracts", "finance", "settings", "profile"]) {
    await page.goto(`/admin/${path}?client=${clientId}`);
    await expect(page.locator("h1")).toBeVisible();
    await page.waitForLoadState("load");
  }
  // O quadro do Instagram continua permitido (o teste nao depende da internet: so da regra).
  await page.goto(`/admin/ideas?client=${clientId}`);
  await page.getByRole("button", { name: /prévia/i }).first().click();
  await expect(page.locator("iframe")).toBeAttached();
  await page.waitForTimeout(1000);
  expect(found, "nenhum bloqueio nas telas").toEqual([]);

  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    const s = document.createElement("script");
    s.src = "https://evil.example/x.js";
    document.body.append(s);
  });
  await expect.poll(() => found.join(" ")).toContain("evil.example");

  const client = await loginAs(browser, owner.email, PASSWORD);
  const portal: string[] = [];
  await watch(client.page, portal);
  for (const path of ["", "/approvals", "/contents", "/ideas", "/metrics", "/meetings", "/profile"]) {
    await client.page.goto(`/portal${path}`);
    await expect(client.page.locator("h1")).toBeVisible();
    await client.page.waitForLoadState("load");
  }
  expect(portal, "nenhum bloqueio no portal").toEqual([]);
  await client.context.close();
  await context.close();
});
