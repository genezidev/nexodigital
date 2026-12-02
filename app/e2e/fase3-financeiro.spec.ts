import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { addMemberRow, createClientRow, tag } from "./helpers/db";
import { apiOk, loginAdmin, loginAs, makePerson, newPage, PASSWORD, today } from "./helpers/fase2";
import { openNavGroup } from "./helpers/ui";
// Financeiro, contratos e relatorios no navegador (spec 0004): jornada da agencia (cobranca, pagamento pela tela,
// estorno), o dono ve saldo, boleto, PIX e recibo, o colaborador nao ve dinheiro, acesso negado para quem nao pode e
// acessibilidade (axe) das telas novas em claro, escuro e celular.

async function axe(page: Page, label: string) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`), label).toEqual([]);
}

test.describe.serial("fase 3: financeiro, contratos e relatorios", () => {
  let clientId: string;
  let invoiceId: string;
  const names = { owner: "", collab: "" };
  let ownerEmail = "";
  let collabEmail = "";
  const DOC = "https://drive.google.com/file/d/abc123/view";

  test.beforeAll(async ({ browser }) => {
    const suffix = tag();
    clientId = await createClientRow(`Cliente Financeiro ${suffix}`);
    const owner = await makePerson(`Dona Financeira ${suffix}`);
    const collab = await makePerson(`Colab Financeiro ${suffix}`);
    await addMemberRow(clientId, owner.id, "CLIENT_OWNER");
    await addMemberRow(clientId, collab.id, "CLIENT_COLLABORATOR");
    names.owner = owner.name;
    names.collab = collab.name;
    ownerEmail = owner.email;
    collabEmail = collab.email;
    const { page, context } = await loginAdmin(browser);
    await apiOk(page, "PUT", "/api/admin/agency-settings", { legalName: "Nexo Digital Ltda", document: "12.345.678/0001-95", city: "Maceio", pix: { keyType: "EMAIL", key: "financeiro@exemplo.test", beneficiary: "Nexo Digital Ltda", city: "Maceio" } });
    await context.close();
  });

  test("agencia: cria a cobranca pela tela, emite, registra pagamento parcial e o estorna", async ({ browser }) => {
    const { page, context } = await loginAdmin(browser);
    await page.goto(`/admin/finance?client=${clientId}`);
    await expect(page.getByText("Nenhuma cobrança ainda")).toBeVisible();
    await page.getByRole("button", { name: "Nova cobrança" }).click();
    const dialog = page.getByRole("dialog", { name: "Nova cobrança" });
    await dialog.getByRole("button", { name: "Criar rascunho" }).click();
    await expect(dialog.getByText("Informe a descrição.")).toBeVisible();
    await dialog.getByLabel("Descrição").fill("Mensalidade de teste e2e");
    await dialog.getByLabel("Valor (R$)").fill("abc");
    await dialog.getByLabel("Vencimento").fill(today().dayIso(28));
    await dialog.getByLabel("Link do boleto (opcional)").fill("http://golpe.example/boleto");
    await dialog.getByRole("button", { name: "Criar rascunho" }).click();
    await expect(dialog.getByText("Valor inválido. Exemplo: 1.200,00")).toBeVisible();
    await dialog.getByLabel("Valor (R$)").fill("1.200,00");
    await dialog.getByRole("button", { name: "Criar rascunho" }).click();
    await expect(dialog.getByText(/recusado/i)).toBeVisible(); // link http recusado pelo servidor, escrito no formulario
    await dialog.getByLabel("Link do boleto (opcional)").fill("https://boletos.exemplo.com.br/abc123");
    await dialog.getByRole("button", { name: "Criar rascunho" }).click();
    await expect(page.getByText("Cobrança criada como rascunho.")).toBeVisible();

    await page.getByRole("link", { name: /Abrir a cobrança Mensalidade de teste e2e/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Mensalidade de teste e2e" })).toBeVisible();
    invoiceId = page.url().split("/admin/finance/")[1].split("?")[0];
    // rascunho: o dono ainda nao enxerga (conferido adiante); emitir
    await page.getByRole("button", { name: "Emitir cobrança" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Emitir cobrança" }).click();
    await expect(page.getByText("Cobrança emitida.")).toBeVisible();

    await page.getByRole("button", { name: "Registrar pagamento" }).click();
    const pay = page.getByRole("dialog", { name: "Registrar pagamento" });
    await pay.getByLabel("Valor recebido (R$)").fill("500,00");
    await pay.getByRole("button", { name: "Registrar pagamento" }).click();
    await expect(pay.getByText("Confirme que o dinheiro entrou na conta da agência.")).toBeVisible();
    await pay.getByLabel("Conferi na conta da agência e confirmo que este valor entrou.").check();
    await pay.getByRole("button", { name: "Registrar pagamento" }).click();
    await expect(page.getByText(/Pagamento registrado/)).toBeVisible();
    await expect(page.getByText("Paga em parte").first()).toBeVisible();
    await expect(page.getByText("R$ 700,00").first()).toBeVisible(); // saldo

    // acima do saldo e recusado, escrito no formulario
    await page.getByRole("button", { name: "Registrar pagamento" }).click();
    const pay2 = page.getByRole("dialog", { name: "Registrar pagamento" });
    await pay2.getByLabel("Valor recebido (R$)").fill("700,01");
    await pay2.getByLabel("Conferi na conta da agência e confirmo que este valor entrou.").check();
    await pay2.getByRole("button", { name: "Registrar pagamento" }).click();
    await expect(pay2.getByText(/maior que o saldo/i)).toBeVisible();
    await pay2.getByRole("button", { name: "Cancelar" }).click();

    // o dono ve o saldo; o pagamento fica no historico mesmo depois do estorno
    await context.close();
  });

  test("dono: ve saldo, boleto, PIX com QR e recibo; colaborador nao ve o menu nem a pagina", async ({ browser }) => {
    const owner = await loginAs(browser, ownerEmail, PASSWORD);
    const p = owner.page;
    await openNavGroup(p, "Minha conta");
    await expect(p.getByRole("link", { name: "Financeiro" })).toBeVisible();
    await p.goto("/portal/finance");
    await expect(p.getByText("Mensalidade de teste e2e")).toBeVisible();
    await p.getByRole("link", { name: /Abrir a cobrança Mensalidade de teste e2e/ }).click();
    await expect(p.getByText("R$ 700,00").first()).toBeVisible();
    await expect(p.getByRole("link", { name: "Abrir o boleto" })).toHaveAttribute("rel", /noopener/);
    await expect(p.getByRole("link", { name: "Abrir o boleto" })).toHaveAttribute("target", "_blank");
    await expect(p.getByRole("img", { name: /QR Code do PIX no valor de R\$\s?700,00/ })).toBeVisible();
    const code = await p.locator("#pix-code").inputValue();
    expect(code.startsWith("000201")).toBe(true);
    expect(code).toContain("5406700.00");
    await p.getByRole("link", { name: /Recibo/ }).first().click();
    await expect(p.getByRole("heading", { level: 1, name: "Recibo de pagamento" })).toBeVisible();
    await expect(p.getByText("quinhentos reais")).toBeVisible();
    await expect(p.getByText("Comprovante de pagamento sem valor fiscal")).toBeVisible();
    await owner.context.close();

    const collab = await loginAs(browser, collabEmail, PASSWORD);
    const c = collab.page;
    await expect(c.getByRole("link", { name: "Financeiro" })).toHaveCount(0);
    await expect(c.getByRole("link", { name: "Contratos" })).toHaveCount(0);
    await c.goto("/portal/finance");
    await expect(c.getByRole("heading", { name: "Acesso negado" })).toBeVisible();
    await expect(c.getByText(/R\$/)).toHaveCount(0);
    await c.goto(`/portal/finance/${invoiceId}`);
    await expect(c.getByRole("heading", { name: "Acesso negado" })).toBeVisible();
    await c.goto("/portal/contracts");
    await expect(c.getByRole("heading", { name: "Acesso negado" })).toBeVisible();
    await collab.context.close();
  });

  test("agencia: estorna o pagamento (saldo volta), STAFF sem concessao nao ve o financeiro e recebe a concessao pela tela", async ({ browser }) => {
    const { page, context } = await loginAdmin(browser);
    await page.goto(`/admin/finance/${invoiceId}?client=${clientId}`);
    await page.getByRole("button", { name: "Estornar" }).click();
    const dlg = page.getByRole("dialog", { name: /Estornar o pagamento de/ });
    await dlg.getByRole("button", { name: "Estornar pagamento" }).click();
    await expect(dlg.getByText(/pelo menos 10 caracteres/)).toBeVisible();
    await dlg.getByLabel("Motivo do estorno").fill("Pagamento lançado na cobrança errada");
    await dlg.getByRole("button", { name: "Estornar pagamento" }).click();
    await expect(page.getByText("Pagamento estornado.")).toBeVisible();
    await expect(page.getByText("Pagamento estornado", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("R$ 1.200,00").first()).toBeVisible();

    const staff = await makePerson(`Equipe Fin ${tag()}`, "STAFF");
    await addMemberRow(clientId, staff.id, "STAFF");
    const s = await loginAs(browser, staff.email, PASSWORD);
    await s.page.goto(`/admin/finance?client=${clientId}`);
    await expect(s.page.getByRole("heading", { name: "Acesso negado" })).toBeVisible();
    await page.goto(`/admin/clients/${clientId}`);
    await page.getByRole("button", { name: new RegExp(`Permitir o financeiro para ${staff.name}`) }).click();
    await expect(page.getByText(/agora pode ler o financeiro/)).toBeVisible();
    await s.page.goto(`/admin/finance?client=${clientId}`);
    await expect(s.page.getByText("Mensalidade de teste e2e")).toBeVisible();
    await expect(s.page.getByRole("button", { name: "Nova cobrança" })).toHaveCount(0); // leitura, nunca escrita
    await s.context.close();
    await context.close();
  });

  test("contrato e relatorio: criados pela tela, compartilhados e publicados; o cliente ve so o que foi liberado", async ({ browser }) => {
    const { page, context } = await loginAdmin(browser);
    await page.goto(`/admin/contracts?client=${clientId}`);
    await page.getByRole("button", { name: "Novo contrato" }).click();
    const c = page.getByRole("dialog", { name: "Novo contrato" });
    await c.getByLabel("Título").fill("Contrato de prestação e2e");
    await c.getByLabel("Link do documento").fill(DOC);
    await c.getByRole("button", { name: "Criar contrato" }).click();
    await expect(page.getByText("Contrato criado como rascunho.")).toBeVisible();
    await expect(page.getByText("Contrato de prestação e2e")).toBeVisible();

    const owner = await loginAs(browser, ownerEmail, PASSWORD);
    await owner.page.goto("/portal/contracts");
    await expect(owner.page.getByText("Contrato de prestação e2e")).toHaveCount(0); // rascunho nao chega ao cliente

    await page.getByRole("button", { name: "Enviar", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Marcar como enviado" }).click();
    await expect(page.getByText("Contrato marcado como enviado.")).toBeVisible();
    await page.getByRole("button", { name: "Compartilhar com o cliente" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Compartilhar" }).click();
    await expect(page.getByText("Contrato compartilhado.")).toBeVisible();
    await owner.page.goto("/portal/contracts");
    await expect(owner.page.getByText("Contrato de prestação e2e")).toBeVisible();

    await page.getByRole("button", { name: "Marcar como assinado" }).click();
    const sg = page.getByRole("dialog", { name: "Marcar como assinado" });
    await sg.getByRole("button", { name: "Marcar como assinado" }).click();
    await expect(sg.getByText(/informe o link do documento assinado, a data e o nome/i)).toBeVisible();
    await sg.getByLabel("Nome de quem assinou").fill("Maria Souza");
    await sg.getByLabel("Link do documento assinado").fill(DOC);
    await sg.getByRole("button", { name: "Marcar como assinado" }).click();
    await expect(page.getByText("Contrato marcado como assinado.")).toBeVisible();
    await expect(page.getByText(/Assinado por/)).toBeVisible();

    await page.goto(`/admin/reports?client=${clientId}`);
    await page.getByRole("button", { name: "Novo relatório" }).click();
    const r = page.getByRole("dialog", { name: "Novo relatório" });
    await r.getByLabel("Título").fill("Relatório de novembro e2e");
    await r.getByLabel("Início do período").fill(today().first);
    await r.getByLabel("Fim do período").fill(today().dayIso(28));
    await r.getByLabel("Resumo executivo").fill("Resumo do mês para o teste.");
    await r.getByRole("button", { name: "Criar rascunho" }).click();
    await expect(page.getByText("Relatório criado como rascunho.")).toBeVisible();
    await owner.page.goto("/portal/reports");
    await expect(owner.page.getByText("Relatório de novembro e2e")).toHaveCount(0);
    await page.getByRole("button", { name: "Publicar" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Publicar relatório" }).click();
    await expect(page.getByText("Relatório publicado.")).toBeVisible();
    await owner.page.goto("/portal/reports");
    await expect(owner.page.getByText("Relatório de novembro e2e")).toBeVisible();
    await expect(owner.page.getByText("Resumo do mês para o teste.")).toBeVisible();
    await owner.context.close();

    const collab = await loginAs(browser, collabEmail, PASSWORD);
    await collab.page.goto("/portal/reports");
    await expect(collab.page.getByText("Relatório de novembro e2e")).toBeVisible(); // o colaborador ve relatorio publicado
    await collab.context.close();
    await context.close();
  });

  for (const [name, w, h, dark] of [["360px claro", 360, 780, false], ["1440px claro", 1440, 900, false], ["360px escuro", 360, 780, true], ["1440px escuro", 1440, 900, true]] as const) {
    test(`acessibilidade (axe) das telas novas: ${name}`, async ({ browser }) => {
      const admin = await newPage(browser, { width: w, height: h, dark });
      await admin.page.goto("/login");
      const { loginViaUi } = await import("./helpers/ui");
      const { ADMIN_EMAIL, seedPassword } = await import("./helpers/ui");
      await loginViaUi(admin.page, ADMIN_EMAIL, seedPassword());
      await expect(admin.page.getByRole("button", { name: /Menu da conta de/ })).toBeVisible();
      for (const url of ["/admin/finance", `/admin/finance?client=${clientId}`, `/admin/finance/${invoiceId}?client=${clientId}`, "/admin/settings", `/admin/contracts?client=${clientId}`, `/admin/reports?client=${clientId}`]) {
        await admin.page.goto(url);
        await expect(admin.page.getByRole("heading", { level: 1 }).first()).toBeVisible();
        await axe(admin.page, `${url} ${name}`);
      }
      await admin.context.close();
      const owner = await loginAs(browser, ownerEmail, PASSWORD, { width: w, height: h, dark });
      for (const url of ["/portal/finance", `/portal/finance/${invoiceId}`, "/portal/contracts", "/portal/reports"]) {
        await owner.page.goto(url);
        await expect(owner.page.getByRole("heading", { level: 1 }).first()).toBeVisible();
        await axe(owner.page, `${url} ${name}`);
      }
      await owner.context.close();
    });
  }
});
