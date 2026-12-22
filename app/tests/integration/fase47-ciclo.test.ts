import { beforeAll, describe, expect, it } from "vitest";
import { resolveTenantContext, type TenantContext } from "@/server/authorization/context";
import { ForbiddenError } from "@/server/errors";
import { createContent, rescheduleContent } from "@/server/services/contents";
import { adjustCyclePeriod, closeCycle, createSubscription, openCycle } from "@/server/services/planning";
import { makePlan } from "./helpers/phase2";
import { appDb, makeWorld, ownerDb, type World } from "./helpers/world";

// Spec 0012, entrega A, contra o banco real: o ciclo acompanha a mensalidade.

let w: World;
let subscriptionId: string;
let admin: TenantContext;
let owner: TenantContext;
let cycleId: string;

const ctxOf = (userId: string) => resolveTenantContext(appDb, { userId, activeClientId: w.clientB });
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const periodOf = async (id: string) => {
  const c = await ownerDb.editorialCycle.findUniqueOrThrow({ where: { id } });
  return [c.startsOn.toISOString().slice(0, 10), c.endsOn.toISOString().slice(0, 10)];
};
const piece = (plannedOn: string) => createContent(appDb, admin, { cycleId, title: "Peca do periodo", format: "ARTE", plannedOn: day(plannedOn) });

beforeAll(async () => {
  w = await makeWorld();
  admin = await ctxOf(w.admin.id);
  owner = await ctxOf(w.ownerB.id);
  // Mensalidade que comeca no dia 10.
  subscriptionId = (await createSubscription(appDb, admin, { planId: (await makePlan()).id, startsOn: day("2026-11-10"), billingDay: 10 })).id;
  cycleId = (await openCycle(appDb, admin, { subscriptionId, year: 2026, month: 12 })).id;
});

describe("ciclo pela mensalidade", () => {
  it("abre do dia 10 ate o dia 9 do mes seguinte", async () => {
    expect(await periodOf(cycleId)).toEqual(["2026-12-10", "2027-01-09"]);
  });

  it("aceita peca em janeiro no ciclo de dezembro e recusa fora do periodo", async () => {
    const ok = await piece("2027-01-02");
    await expect(piece("2027-01-10")).rejects.toMatchObject({ code: "OUTSIDE_CYCLE_MONTH" });
    await expect(piece("2026-12-09")).rejects.toMatchObject({ code: "OUTSIDE_CYCLE_MONTH" });
    await rescheduleContent(appDb, admin, ok.id, "2027-01-09");
    await expect(rescheduleContent(appDb, admin, ok.id, "2027-01-10")).rejects.toMatchObject({ code: "OUTSIDE_CYCLE_MONTH" });
  });

  it("ciclo criado sem datas (versao anterior do app) recebe o periodo do banco", async () => {
    const c = await ownerDb.editorialCycle.create({ data: { clientId: w.clientB, subscriptionId, year: 2027, month: 2, quota: 1 } });
    expect(await periodOf(c.id)).toEqual(["2027-02-10", "2027-03-09"]);
  });

  it("administrador ajusta o periodo; cliente nao; encerrado nao muda", async () => {
    await adjustCyclePeriod(appDb, admin, cycleId, { startsOn: "2026-12-12", endsOn: "2027-01-11" });
    expect(await periodOf(cycleId)).toEqual(["2026-12-12", "2027-01-11"]);
    await expect(adjustCyclePeriod(appDb, admin, cycleId, { startsOn: "2027-01-11", endsOn: "2026-12-12" })).rejects.toMatchObject({ code: "INVALID_PERIOD" });
    await expect(adjustCyclePeriod(appDb, owner, cycleId, { startsOn: "2026-12-01", endsOn: "2026-12-31" })).rejects.toBeInstanceOf(ForbiddenError);
    await closeCycle(appDb, admin, cycleId);
    await expect(adjustCyclePeriod(appDb, admin, cycleId, { startsOn: "2026-12-10", endsOn: "2027-01-09" })).rejects.toMatchObject({ code: "CYCLE_CLOSED" });
  });
});
