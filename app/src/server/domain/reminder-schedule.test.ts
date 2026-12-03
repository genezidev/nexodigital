import { describe, expect, it } from "vitest";
import { zonedToInstant } from "./meeting-state";
import { nextRun, type Schedule } from "./reminder-schedule";

const TZ = "America/Maceio";
const at = (date: string, time = "09:00", tz = TZ) => zonedToInstant(date, time, tz)!;
const weekly: Schedule = { timezone: TZ, localTime: "09:00", repeat: "SEMANAL", anchorDay: 4 };
const monthly31: Schedule = { timezone: TZ, localTime: "09:00", repeat: "MENSAL", anchorDay: 31 };

describe("nextRun", () => {
  it("sem repeticao nao ha proxima", () => {
    expect(nextRun(at("2027-01-04"), { ...weekly, repeat: "NENHUMA" }, at("2027-01-04", "09:05"))).toBeNull();
  });

  it("semanal: sete dias depois, na mesma hora local", () => {
    expect(nextRun(at("2027-01-04"), weekly, at("2027-01-04", "09:05"))).toEqual(at("2027-01-11"));
  });

  it("tarefa atrasada pula as datas que ja passaram", () => {
    expect(nextRun(at("2027-01-04"), weekly, at("2027-01-27"))).toEqual(at("2027-02-01"));
  });

  it("mensal do dia 31 cai no fim dos meses curtos e volta ao 31", () => {
    const fev = nextRun(at("2027-01-31"), monthly31, at("2027-01-31", "09:05"));
    expect(fev).toEqual(at("2027-02-28"));
    expect(nextRun(fev!, monthly31, at("2027-02-28", "09:05"))).toEqual(at("2027-03-31"));
    expect(nextRun(at("2027-12-31"), monthly31, at("2027-12-31", "09:05"))).toEqual(at("2028-01-31"));
  });

  it("mantem a hora de parede quando o fuso muda de deslocamento", () => {
    const lisbon: Schedule = { timezone: "Europe/Lisbon", localTime: "09:00", repeat: "SEMANAL", anchorDay: 22 };
    const next = nextRun(at("2027-03-22", "09:00", "Europe/Lisbon"), lisbon, at("2027-03-23"));
    expect(next?.toISOString()).toBe("2027-03-29T08:00:00.000Z");
  });
});
