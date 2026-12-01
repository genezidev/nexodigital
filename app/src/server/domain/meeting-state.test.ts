import { describe, expect, it } from "vitest";
import { canMoveMeeting, formatMeetingWhen, instantToZoned, isMeetingFrozen, isValidTimeZone, meetingVisibleToClient, nextMeetingStatuses, zonedToInstant } from "./meeting-state";

describe("maquina de status da reuniao", () => {
  it("agendada vai a realizada ou cancelada; realizada e final; cancelada so volta a agendada", () => {
    expect(nextMeetingStatuses("AGENDADA")).toEqual(["REALIZADA", "CANCELADA"]);
    expect(nextMeetingStatuses("REALIZADA")).toEqual([]);
    expect(canMoveMeeting("CANCELADA", "AGENDADA")).toBe(true);
    expect(canMoveMeeting("CANCELADA", "REALIZADA")).toBe(false);
    expect(canMoveMeeting("REALIZADA", "AGENDADA")).toBe(false);
  });
  it("o cliente ve compartilhada e nao cancelada; congelada so realizada e compartilhada", () => {
    expect(meetingVisibleToClient({ status: "AGENDADA", visibility: "COMPARTILHADO" })).toBe(true);
    expect(meetingVisibleToClient({ status: "CANCELADA", visibility: "COMPARTILHADO" })).toBe(false);
    expect(meetingVisibleToClient({ status: "REALIZADA", visibility: "INTERNO" })).toBe(false);
    expect(isMeetingFrozen({ status: "REALIZADA", visibility: "COMPARTILHADO" })).toBe(true);
    expect(isMeetingFrozen({ status: "AGENDADA", visibility: "COMPARTILHADO" })).toBe(false);
  });
});

describe("hora local e instante", () => {
  it("Maceio e UTC-3: 14:30 local e 17:30 UTC, e volta igual", () => {
    const at = zonedToInstant("2026-12-10", "14:30", "America/Maceio")!;
    expect(at.toISOString()).toBe("2026-12-10T17:30:00.000Z");
    expect(instantToZoned(at, "America/Maceio")).toEqual({ date: "2026-12-10", time: "14:30" });
  });
  it("outro fuso muda o instante, nao a hora de parede", () => {
    expect(zonedToInstant("2026-12-10", "14:30", "America/Manaus")!.toISOString()).toBe("2026-12-10T18:30:00.000Z");
    expect(zonedToInstant("2026-07-01", "09:00", "Europe/Lisbon")!.toISOString()).toBe("2026-07-01T08:00:00.000Z"); // verao
    expect(zonedToInstant("2026-12-01", "09:00", "Europe/Lisbon")!.toISOString()).toBe("2026-12-01T09:00:00.000Z");
  });
  it("meia-noite e fim do dia nao viram outro dia", () => {
    expect(instantToZoned(zonedToInstant("2026-12-31", "23:59", "America/Maceio")!, "America/Maceio")).toEqual({ date: "2026-12-31", time: "23:59" });
    expect(instantToZoned(zonedToInstant("2026-12-31", "00:00", "America/Maceio")!, "America/Maceio")).toEqual({ date: "2026-12-31", time: "00:00" });
  });
  it("recusa data, hora ou fuso invalidos", () => {
    expect(zonedToInstant("2026-02-31", "10:00", "America/Maceio")).toBeNull();
    expect(zonedToInstant("2026-12-10", "25:00", "America/Maceio")).toBeNull();
    expect(zonedToInstant("2026-12-10", "10:00", "Marte/Olympus")).toBeNull();
    expect(zonedToInstant("", "", "")).toBeNull();
    expect(isValidTimeZone("America/Maceio")).toBe(true);
    expect(isValidTimeZone("nao-existe")).toBe(false);
  });
  it("o texto mostra o fuso da reuniao", () => {
    expect(formatMeetingWhen(new Date("2026-12-10T17:30:00Z"), "America/Maceio")).toBe("10/12/2026 às 14:30 (America/Maceio)");
  });
});
