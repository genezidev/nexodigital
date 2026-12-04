import { beforeAll, describe, expect, it } from "vitest";
import { http } from "./helpers/http";
import { makePhase2World, type Phase2World } from "./helpers/phase2";

// Fase 4, e-mail e agendador por HTTP real: a rota de tarefas so responde com o segredo (senao 404 igual a rota
// inexistente), e as preferencias de e-mail sao da PROPRIA pessoa, com corpo fechado.

const SECRET = "segredo-de-teste-das-tarefas-agendadas-0001";
let x: Phase2World;

beforeAll(async () => {
  x = await makePhase2World();
});

describe("rota de tarefas agendadas", () => {
  it("sem segredo, com segredo errado ou com tarefa desconhecida: o MESMO 404", async () => {
    const semSegredo = await http("/api/internal/jobs/daily", { method: "POST", body: {} });
    const errado = await http("/api/internal/jobs/daily", { method: "POST", body: {}, headers: { "x-job-secret": "errado" } });
    const outra = await http("/api/internal/jobs/nao-existe", { method: "POST", body: {}, headers: { "x-job-secret": SECRET } });
    expect(semSegredo.status).toBe(404);
    expect(errado.status).toBe(404);
    expect(outra.status).toBe(404);
    const sem = (t: string) => t.replace(/"requestId":"[^"]*"/, "");
    expect(sem(errado.text)).toBe(sem(semSegredo.text));
    expect(sem(outra.text)).toBe(sem(semSegredo.text));
  });

  it("sessao de admin NAO substitui o segredo", async () => {
    const r = await http("/api/internal/jobs/daily", { method: "POST", body: {}, cookie: x.cookie.admin });
    expect(r.status).toBe(404);
  });

  it("com o segredo: roda e responde so contagens (sem enderecos nem textos)", async () => {
    const r = await http("/api/internal/jobs/daily", { method: "POST", body: {}, headers: { "x-job-secret": SECRET } });
    expect(r.status).toBe(200);
    const body = r.json as { reminders: number; digests: number; errors: string[]; drain: Record<string, unknown> };
    expect(Object.keys(body).sort()).toEqual(["digests", "drain", "errors", "followUps", "push", "reminders", "scheduled"]);
    expect(body.errors).toEqual([]);
    expect(r.text).not.toContain("@");
    const d = await http("/api/internal/jobs/drain", { method: "POST", body: {}, headers: { "x-job-secret": SECRET } });
    expect(d.status).toBe(200);
  });

  it("outra origem (CSRF) e recusada mesmo com o segredo", async () => {
    const r = await http("/api/internal/jobs/drain", { method: "POST", body: {}, origin: "https://outro-site.example", headers: { "x-job-secret": SECRET } });
    expect(r.status).toBeGreaterThanOrEqual(400);
  });
});

describe("preferencias de e-mail", () => {
  it("cada pessoa grava as proprias; sem sessao 401; corpo com campo extra ou tipo errado e recusado", async () => {
    expect((await http("/api/me/email-preferences", { method: "PUT", body: { emailImmediate: true, emailDigest: true } })).status).toBe(401);
    const ok = await http("/api/me/email-preferences", { method: "PUT", cookie: x.cookie.ownerA, body: { emailImmediate: false, emailDigest: true } });
    expect(ok.status).toBe(200);
    expect(ok.json).toEqual({ emailImmediate: false, emailDigest: true });
    for (const body of [{ emailImmediate: true, emailDigest: true, userId: "00000000-0000-4000-8000-000000000000" }, { emailImmediate: "sim", emailDigest: true }, { emailImmediate: true }]) {
      const bad = await http("/api/me/email-preferences", { method: "PUT", cookie: x.cookie.ownerA, body });
      expect(bad.status, JSON.stringify(body)).toBe(422);
    }
    const csrf = await http("/api/me/email-preferences", { method: "PUT", cookie: x.cookie.ownerA, origin: "https://outro-site.example", body: { emailImmediate: true, emailDigest: true } });
    expect(csrf.status).toBeGreaterThanOrEqual(400);
    // a preferencia de uma pessoa nao muda a de outra
    const other = await http("/api/me/email-preferences", { method: "PUT", cookie: x.cookie.collabA, body: { emailImmediate: true, emailDigest: false } });
    expect(other.json).toEqual({ emailImmediate: true, emailDigest: false });
  });
});
