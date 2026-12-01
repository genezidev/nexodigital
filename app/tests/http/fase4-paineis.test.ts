import { beforeAll, describe, expect, it } from "vitest";
import { http } from "./helpers/http";
import { api, makePhase2World, type Phase2World } from "./helpers/phase2";

// Paineis por HTTP real (app compilado): o painel do cliente mostra so o dele (nunca nome nem dado de outro cliente), o colaborador
// nao ve cobranca, quem nao entrou nao ve nada, e o painel da agencia lista pendencias so para a agencia.

let x: Phase2World;
const body = (extra: Record<string, unknown> = {}) => ({ title: "Reunião do painel HTTP", date: "2999-01-01", time: "10:00", timezone: "America/Maceio", participants: [], ...extra });

beforeAll(async () => {
  x = await makePhase2World();
  const admin = api(x.cookie.admin);
  const a = await admin.post(`/api/admin/clients/${x.w.clientA}/meetings`, body());
  const id = (a.json as { id: string }).id;
  await admin.post(`/api/admin/clients/${x.w.clientA}/meetings/${id}/visibility`, { visibility: "COMPARTILHADO" });
  await admin.post(`/api/admin/clients/${x.w.clientB}/meetings`, body({ title: "Reunião secreta do cliente B" }));
});

describe("painel do cliente", () => {
  it("dono e colaborador veem o painel com a proxima reuniao compartilhada e nunca a do outro cliente", async () => {
    for (const cookie of [x.cookie.ownerA, x.cookie.collabA]) {
      const page = await http("/portal", { cookie });
      expect(page.status).toBe(200);
      expect(page.text).toContain("Ações necessárias");
      expect(page.text).toContain("Próxima reunião");
      expect(page.text).toContain("Reunião do painel HTTP");
      expect(page.text).not.toContain("Reunião secreta do cliente B");
    }
  });

  it("o colaborador nao recebe cobranca no painel; sem sessao o painel nao abre", async () => {
    const collab = await http("/portal", { cookie: x.cookie.collabA });
    expect(collab.text).not.toContain("Cobrança em aberto");
    expect(collab.text).not.toContain("Cobrança vencida");
    const anon = await http("/portal");
    expect(anon.text).not.toContain("Próxima reunião");
  });

  it("o dono do cliente B ve o painel dele sem nada do cliente A", async () => {
    const page = await http("/portal", { cookie: x.cookie.ownerB });
    expect(page.status).toBe(200);
    expect(page.text).not.toContain("Reunião do painel HTTP");
  });
});

describe("painel da agencia", () => {
  it("ADMIN e STAFF veem o painel de pendencias; o dono do cliente nao entra na area da agencia", async () => {
    const adminPage = await http("/admin", { cookie: x.cookie.admin });
    expect(adminPage.status).toBe(200);
    expect(adminPage.text).toContain("Pendências por cliente");
    const staffPage = await http("/admin", { cookie: x.cookie.staffA });
    expect(staffPage.status).toBe(200);
    expect(staffPage.text).not.toContain("Cobranças vencidas"); // STAFF sem concessao nao ve financeiro
    const owner = await http("/admin", { cookie: x.cookie.ownerA });
    expect(owner.text).not.toContain("Pendências por cliente");
  });
});
