import { beforeAll, describe, expect, it } from "vitest";
import { resolveTenantContext, type TenantContext } from "@/server/authorization/context";
import { withTenant } from "@/server/db/scope";
import { ConflictError, ForbiddenError, NotFoundError } from "@/server/errors";
import { addContractVersion, createContract, getContract, listContracts, updateContract } from "@/server/services/contracts";
import { loadMyNotifications } from "@/server/services/notifications";
import { createReport, editReportDraft, getReport, listReports, publishReportVersion, startNewReportVersion } from "@/server/services/reports";
import { appDb, makeWorld, ownerDb, type World } from "./helpers/world";
import { makePhase2, makeStaffAssigned } from "./helpers/phase2";

// Contratos e relatorios (spec 0004, P2 e P3) contra o banco real: visibilidade por papel, versoes imutaveis, ASSINADO so
// com evidencia, publicacao so do ADMIN, retrato imutavel, correcao por nova versao.

let w: World;
let admin: TenantContext;
let owner: TenantContext;
let collab: TenantContext;
let staff: TenantContext;
let ownerB: TenantContext;

const ctxOf = (userId: string, clientId: string) => resolveTenantContext(appDb, { userId, activeClientId: clientId });
const DOC = "https://drive.google.com/file/d/abc123/view";
const period = { periodStart: "2026-11-01", periodEnd: "2026-11-30" };
const content = { ...period, summary: "Resumo executivo do mes", highlights: "Destaque A", limitations: "Limite X", learnings: "Aprendizado Y", nextSteps: "Proximo Z", documentUrl: DOC };

beforeAll(async () => {
  w = await makeWorld();
  await makePhase2(w.clientA, w.admin.id, w.ownerA.id);
  const staffUser = await makeStaffAssigned(w.clientA, "staff-doc");
  admin = await ctxOf(w.admin.id, w.clientA);
  owner = await ctxOf(w.ownerA.id, w.clientA);
  collab = await ctxOf(w.collabA.id, w.clientA);
  staff = await ctxOf(staffUser.id, w.clientA);
  ownerB = await ctxOf(w.ownerB.id, w.clientB);
});

describe("contratos", () => {
  it("rascunho so a agencia ve; nao se compartilha rascunho; enviado e compartilhado o dono ve e e avisado; colaborador e STAFF nao", async () => {
    const { id } = await createContract(appDb, admin, { title: "CONTRATO-VISIVEL", documentUrl: DOC });
    expect((await listContracts(appDb, owner)).some((c) => c.id === id)).toBe(false);
    await expect(getContract(appDb, owner, id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(updateContract(appDb, admin, id, { visibility: "COMPARTILHADO" })).rejects.toMatchObject({ code: "DRAFT_NOT_SHAREABLE" });

    await updateContract(appDb, admin, id, { status: "ENVIADO", visibility: "COMPARTILHADO" });
    const seen = await getContract(appDb, owner, id);
    expect(seen).toMatchObject({ title: "CONTRATO-VISIVEL", status: "ENVIADO", versionCount: 1 });
    expect(seen.currentVersion?.documentUrl).toBe(DOC);
    expect((await loadMyNotifications(appDb, w.ownerA.id, 50)).items.some((n) => n.type === "CONTRACT_SHARED" && n.detail === "CONTRATO-VISIVEL")).toBe(true);
    expect((await loadMyNotifications(appDb, w.collabA.id, 50)).items.some((n) => n.type === "CONTRACT_SHARED")).toBe(false);

    await expect(listContracts(appDb, collab)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listContracts(appDb, staff)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createContract(appDb, owner, { title: "x", documentUrl: DOC })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getContract(appDb, ownerB, id)).rejects.toBeInstanceOf(NotFoundError);
    expect(await withTenant(appDb, collab, (s) => s.tx.contract.count())).toBe(0);
  });

  it("contrato nao compartilhado: nem o dono nem as versoes dele aparecem, nem por SQL direto", async () => {
    const { id } = await createContract(appDb, admin, { title: "CONTRATO-INTERNO", documentUrl: DOC });
    await updateContract(appDb, admin, id, { status: "ENVIADO" });
    expect((await listContracts(appDb, owner)).some((c) => c.id === id)).toBe(false);
    expect(await withTenant(appDb, owner, (s) => s.tx.contractVersion.count({ where: { contractId: id } }))).toBe(0);
  });

  it("links invalidos sao recusados (http, IP, usuario e senha, rede interna)", async () => {
    for (const documentUrl of ["http://x.com/a", "https://127.0.0.1/a", "https://u:p@x.com.br/a", "https://intranet.local/a", "javascript:alert(1)", ""]) {
      await expect(createContract(appDb, admin, { title: "L", documentUrl }), documentUrl).rejects.toBeDefined();
    }
    await expect(createContract(appDb, admin, { title: "L", documentUrl: DOC, signingUrl: "http://assina.com/x" })).rejects.toMatchObject({ code: "INVALID_LINK" });
  });

  it("trocar o documento cria versao nova; a anterior nunca muda (nem para o dono do banco)", async () => {
    const { id } = await createContract(appDb, admin, { title: "CONTRATO-VERSOES", documentUrl: DOC });
    const v2 = await addContractVersion(appDb, admin, id, { documentUrl: "https://drive.google.com/file/d/xyz789/view", note: "Clausula 5 revisada" });
    expect(v2.number).toBe(2);
    const detail = await getContract(appDb, admin, id);
    expect(detail.versions.map((v) => v.number)).toEqual([2, 1]);
    expect(detail.currentVersion?.number).toBe(2);
    const first = detail.versions.find((v) => v.number === 1)!;
    await expect(withTenant(appDb, admin, (s) => s.tx.$executeRaw`UPDATE contract_versions SET document_url = 'https://golpe.example/x' WHERE id = ${first.id}::uuid`)).rejects.toThrow();
    await expect(ownerDb.$executeRaw`DELETE FROM contract_versions WHERE id = ${first.id}::uuid`).rejects.toThrow();
  });

  it("ASSINADO exige link do documento assinado, data e nome de quem assinou; encerrado nao reabre", async () => {
    const { id } = await createContract(appDb, admin, { title: "CONTRATO-ASSINATURA", documentUrl: DOC });
    await updateContract(appDb, admin, id, { status: "ENVIADO" });
    await expect(updateContract(appDb, admin, id, { status: "ASSINADO" })).rejects.toMatchObject({ code: "SIGNATURE_EVIDENCE_REQUIRED" });
    await expect(updateContract(appDb, admin, id, { status: "ASSINADO", signedOn: "2026-11-20", signedBy: "A" , signedEvidenceUrl: DOC })).rejects.toMatchObject({ code: "SIGNATURE_EVIDENCE_REQUIRED" });
    await expect(updateContract(appDb, admin, id, { status: "ASSINADO", signedOn: "2026-11-20", signedBy: "Maria Souza" })).rejects.toMatchObject({ code: "SIGNATURE_EVIDENCE_REQUIRED" });
    await updateContract(appDb, admin, id, { status: "ASSINADO", signedOn: "2026-11-20", signedBy: "Maria Souza", signedEvidenceUrl: "https://drive.google.com/file/d/assinado/view" });
    expect(await getContract(appDb, admin, id)).toMatchObject({ status: "ASSINADO", signedBy: "Maria Souza", signedOn: "2026-11-20" });
    await updateContract(appDb, admin, id, { status: "ENCERRADO" });
    await expect(updateContract(appDb, admin, id, { status: "ENVIADO" })).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
    await expect(addContractVersion(appDb, admin, id, { documentUrl: DOC })).rejects.toBeInstanceOf(ConflictError);
    // banco: marcar ASSINADO por SQL sem evidencia tambem e recusado (CHECK)
    const { id: id2 } = await createContract(appDb, admin, { title: "CONTRATO-SQL", documentUrl: DOC });
    await expect(withTenant(appDb, admin, (s) => s.tx.$executeRaw`UPDATE contracts SET status = 'ASSINADO' WHERE id = ${id2}::uuid`)).rejects.toThrow();
    // contrato nunca se apaga
    await expect(ownerDb.$executeRaw`DELETE FROM contracts WHERE id = ${id2}::uuid`).rejects.toThrow();
  });
});

describe("relatorios", () => {
  it("rascunho da equipe nao chega ao cliente; STAFF nao publica; o ADMIN publica e dono e colaborador veem, com aviso", async () => {
    const created = await createReport(appDb, staff, { kind: "MENSAL", title: "RELATORIO-NOV", ...content });
    expect((await listReports(appDb, owner)).some((r) => r.id === created.reportId)).toBe(false);
    expect((await listReports(appDb, collab)).some((r) => r.id === created.reportId)).toBe(false);
    await expect(getReport(appDb, owner, created.reportId)).rejects.toBeInstanceOf(NotFoundError);
    await expect(publishReportVersion(appDb, staff, created.versionId)).rejects.toBeInstanceOf(ForbiddenError);
    // mesmo por SQL, o banco nao deixa a equipe publicar
    await expect(withTenant(appDb, staff, (s) => s.tx.$executeRaw`UPDATE report_versions SET status = 'PUBLICADA', published_at = now(), published_by_id = ${staff.userId}::uuid WHERE id = ${created.versionId}::uuid`)).rejects.toThrow();

    await publishReportVersion(appDb, admin, created.versionId);
    for (const c of [owner, collab]) {
      const r = await getReport(appDb, c, created.reportId);
      expect(r.current).toMatchObject({ status: "PUBLICADA", summary: "Resumo executivo do mes", number: 1 });
    }
    for (const u of [w.ownerA.id, w.collabA.id]) expect((await loadMyNotifications(appDb, u, 50)).items.some((n) => n.type === "REPORT_PUBLISHED" && n.detail === "RELATORIO-NOV"), u).toBe(true);
    await expect(getReport(appDb, ownerB, created.reportId)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("publicado e retrato imutavel (servico e banco); correcao cria versao nova, o cliente continua vendo a publicada ate a nova sair", async () => {
    const r = await createReport(appDb, admin, { kind: "AUDITORIA_INICIAL", title: "RELATORIO-RETRATO", ...content });
    await publishReportVersion(appDb, admin, r.versionId);
    await expect(editReportDraft(appDb, admin, r.versionId, { ...content, summary: "Adulterado" })).rejects.toMatchObject({ code: "NOT_DRAFT" });
    await expect(ownerDb.$executeRaw`UPDATE report_versions SET summary = 'Adulterado' WHERE id = ${r.versionId}::uuid`).rejects.toThrow();
    await expect(ownerDb.$executeRaw`DELETE FROM report_versions WHERE id = ${r.versionId}::uuid`).rejects.toThrow();
    await expect(publishReportVersion(appDb, admin, r.versionId)).rejects.toMatchObject({ code: "NOT_DRAFT" });

    const v2 = await startNewReportVersion(appDb, admin, r.reportId);
    expect(v2.number).toBe(2);
    await expect(startNewReportVersion(appDb, admin, r.reportId)).rejects.toMatchObject({ code: "DRAFT_EXISTS" });
    await editReportDraft(appDb, admin, v2.versionId, { ...content, summary: "Resumo corrigido" });
    expect((await getReport(appDb, owner, r.reportId)).current).toMatchObject({ number: 1, summary: "Resumo executivo do mes" }); // rascunho invisivel
    expect((await getReport(appDb, admin, r.reportId)).current).toMatchObject({ number: 2, status: "RASCUNHO" });

    await publishReportVersion(appDb, admin, v2.versionId);
    const after = await getReport(appDb, owner, r.reportId);
    expect(after.current).toMatchObject({ number: 2, summary: "Resumo corrigido", status: "PUBLICADA" });
    const states = (await getReport(appDb, admin, r.reportId)).versions.map((v) => `${v.number}:${v.status}`).sort();
    expect(states).toEqual(["1:SUBSTITUIDA", "2:PUBLICADA"]);
  });

  it("periodo invertido, resumo vazio e link invalido sao recusados", async () => {
    await expect(createReport(appDb, admin, { kind: "OUTRO", title: "x", ...content, periodEnd: "2026-10-01" })).rejects.toMatchObject({ code: "INVALID_PERIOD" });
    await expect(createReport(appDb, admin, { kind: "OUTRO", title: "x", ...content, summary: "   " })).rejects.toMatchObject({ code: "SUMMARY_REQUIRED" });
    await expect(createReport(appDb, admin, { kind: "OUTRO", title: "x", ...content, documentUrl: "http://x.com/a.pdf" })).rejects.toMatchObject({ code: "INVALID_LINK" });
  });

  it("o retrato das entregas do mes e guardado na publicacao quando o ciclo existe", async () => {
    const r = await createReport(appDb, admin, { kind: "MENSAL", title: "RELATORIO-SNAPSHOT", ...content, periodStart: "2026-11-01", periodEnd: "2026-11-30" });
    await publishReportVersion(appDb, admin, r.versionId);
    const pub = (await getReport(appDb, owner, r.reportId)).current;
    expect(pub.deliverySnapshot).not.toBeNull();
    expect(Object.keys(pub.deliverySnapshot ?? {})).toEqual(expect.arrayContaining(["quota", "planned", "published"]));
  });
});
