import { Prisma } from "@/generated/prisma/client";
import type { ContractStatus, Visibility } from "@/generated/prisma/enums";
import type { TenantContext } from "@/server/authorization/context";
import { assertCan } from "@/server/authorization/permissions";
import type { Db } from "@/server/db/client";
import { withTenant } from "@/server/db/scope";
import { validateHttpsLink } from "@/server/domain/external-link";
import { ConflictError, DomainRuleError, NotFoundError } from "@/server/errors";
import { recordAudit } from "@/server/repositories/audit";
import { notify } from "@/server/services/notifications";

// Contratos (spec 0004, P2, D-0029): documento por LINK (sem arquivo na VPS), versoes imutaveis, ASSINADO so com evidencia
// (link do documento assinado, data e nome de quem assinou). O dono so ve o COMPARTILHADO; colaborador nunca.

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export function requireHttpsLink(raw: string | null | undefined, label = "O link"): string | null {
  if (raw === undefined || raw === null || raw.trim() === "") return null;
  const link = validateHttpsLink(raw.trim());
  if (!link.ok) throw new DomainRuleError("INVALID_LINK", `${label} foi recusado (${link.reason}).`);
  return link.href;
}

export interface ContractDto {
  id: string;
  title: string;
  status: ContractStatus;
  visibility: Visibility;
  startsOn: string | null;
  endsOn: string | null;
  signingUrl: string | null;
  signedOn: string | null;
  signedBy: string | null;
  signedEvidenceUrl: string | null;
  currentVersion: { id: string; number: number; documentUrl: string; note: string | null; createdAt: string } | null;
  versionCount: number;
}

type Row = Awaited<ReturnType<typeof loadRows>>[number];

async function loadRows(s: { tx: Prisma.TransactionClient; ctx: TenantContext }, where: Prisma.ContractWhereInput = {}) {
  return s.tx.contract.findMany({
    where: { clientId: s.ctx.clientId, ...where },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    include: { versions: { orderBy: { number: "desc" } } },
  });
}

function toDto(c: Row): ContractDto {
  const cur = c.versions.find((v) => v.id === c.currentVersionId) ?? c.versions[0] ?? null;
  return {
    id: c.id,
    title: c.title,
    status: c.status,
    visibility: c.visibility,
    startsOn: iso(c.startsOn),
    endsOn: iso(c.endsOn),
    signingUrl: c.signingUrl,
    signedOn: iso(c.signedOn),
    signedBy: c.signedBy,
    signedEvidenceUrl: c.signedEvidenceUrl,
    currentVersion: cur ? { id: cur.id, number: cur.number, documentUrl: cur.documentUrl, note: cur.note, createdAt: cur.createdAt.toISOString() } : null,
    versionCount: c.versions.length,
  };
}

export async function listContracts(db: Db, ctx: TenantContext): Promise<ContractDto[]> {
  assertCan(ctx, "contract:read");
  return withTenant(db, ctx, async (s) => (await loadRows(s)).map(toDto));
}

export async function getContract(db: Db, ctx: TenantContext, id: string) {
  assertCan(ctx, "contract:read");
  return withTenant(db, ctx, async (s) => {
    const [row] = await loadRows(s, { id });
    if (!row) throw new NotFoundError();
    return { ...toDto(row), versions: row.versions.map((v) => ({ id: v.id, number: v.number, documentUrl: v.documentUrl, note: v.note, createdAt: v.createdAt.toISOString() })) };
  });
}

export interface NewContractInput {
  title: string;
  startsOn?: string | null;
  endsOn?: string | null;
  signingUrl?: string | null;
  documentUrl: string;
  note?: string | null;
}

export async function createContract(db: Db, ctx: TenantContext, input: NewContractInput) {
  assertCan(ctx, "contract:manage");
  const documentUrl = requireHttpsLink(input.documentUrl, "O link do documento");
  if (!documentUrl) throw new DomainRuleError("DOCUMENT_REQUIRED", "Informe o link do documento do contrato.");
  const signingUrl = requireHttpsLink(input.signingUrl, "O link de assinatura");
  return withTenant(db, ctx, async (s) => {
    const c = await s.tx.contract.create({
      data: { clientId: ctx.clientId, title: input.title.trim(), startsOn: input.startsOn ? new Date(`${input.startsOn}T00:00:00Z`) : null, endsOn: input.endsOn ? new Date(`${input.endsOn}T00:00:00Z`) : null, signingUrl, createdById: ctx.userId },
    });
    const v = await s.tx.contractVersion.create({ data: { clientId: ctx.clientId, contractId: c.id, number: 1, documentUrl, note: input.note?.trim() || null, createdById: ctx.userId } });
    await s.tx.contract.updateMany({ where: { id: c.id, clientId: ctx.clientId }, data: { currentVersionId: v.id, updatedAt: new Date() } });
    await recordAudit(s, { action: "contract.created", entityType: "contract", entityId: c.id, diff: { title: c.title, documentHost: new URL(documentUrl).host } });
    return { id: c.id };
  });
}

/** Troca do documento = NOVA versao (a anterior nunca muda). */
export async function addContractVersion(db: Db, ctx: TenantContext, contractId: string, input: { documentUrl: string; note?: string | null }) {
  assertCan(ctx, "contract:manage");
  const documentUrl = requireHttpsLink(input.documentUrl, "O link do documento");
  if (!documentUrl) throw new DomainRuleError("DOCUMENT_REQUIRED", "Informe o link do documento.");
  return withTenant(db, ctx, async (s) => {
    const c = await s.tx.contract.findFirst({ where: { id: contractId, clientId: ctx.clientId }, select: { id: true, status: true } });
    if (!c) throw new NotFoundError();
    if (c.status === "ENCERRADO") throw new ConflictError("CONTRACT_CLOSED", "Contrato encerrado nao recebe versao nova.");
    const last = await s.tx.contractVersion.aggregate({ where: { contractId, clientId: ctx.clientId }, _max: { number: true } });
    const v = await s.tx.contractVersion.create({ data: { clientId: ctx.clientId, contractId, number: (last._max.number ?? 0) + 1, documentUrl, note: input.note?.trim() || null, createdById: ctx.userId } });
    await s.tx.contract.updateMany({ where: { id: contractId, clientId: ctx.clientId }, data: { currentVersionId: v.id, updatedAt: new Date() } });
    await recordAudit(s, { action: "contract.version_added", entityType: "contract", entityId: contractId, diff: { number: v.number, documentHost: new URL(documentUrl).host } });
    return { versionId: v.id, number: v.number };
  });
}

export interface ContractPatch {
  title?: string;
  startsOn?: string | null;
  endsOn?: string | null;
  signingUrl?: string | null;
  status?: ContractStatus;
  visibility?: Visibility;
  signedOn?: string | null;
  signedBy?: string | null;
  signedEvidenceUrl?: string | null;
}

const NEXT: Record<ContractStatus, ContractStatus[]> = { RASCUNHO: ["ENVIADO"], ENVIADO: ["ASSINADO", "ENCERRADO"], ASSINADO: ["ENCERRADO"], ENCERRADO: [] };

export async function updateContract(db: Db, ctx: TenantContext, contractId: string, patch: ContractPatch) {
  assertCan(ctx, "contract:manage");
  const signingUrl = patch.signingUrl === undefined ? undefined : requireHttpsLink(patch.signingUrl, "O link de assinatura");
  const evidence = patch.signedEvidenceUrl === undefined ? undefined : requireHttpsLink(patch.signedEvidenceUrl, "O link do documento assinado");
  return withTenant(db, ctx, async (s) => {
    const c = await s.tx.contract.findFirst({ where: { id: contractId, clientId: ctx.clientId } });
    if (!c) throw new NotFoundError();
    const toStatus = patch.status ?? c.status;
    if (toStatus !== c.status && !NEXT[c.status].includes(toStatus)) throw new DomainRuleError("INVALID_TRANSITION", `Nao ha passagem de ${c.status} para ${toStatus}.`, NEXT[c.status]);
    if (toStatus === "ASSINADO") {
      // O sistema nunca afirma assinatura sem evidencia: link do documento assinado, data e nome de quem assinou.
      const signedOn = patch.signedOn ?? iso(c.signedOn);
      const signedBy = (patch.signedBy ?? c.signedBy ?? "").trim();
      const proof = evidence === undefined ? c.signedEvidenceUrl : evidence;
      if (!signedOn || signedBy.length < 2 || !proof) throw new DomainRuleError("SIGNATURE_EVIDENCE_REQUIRED", "Para marcar como assinado, informe o link do documento assinado, a data e o nome de quem assinou.");
    }
    const visibility = patch.visibility ?? c.visibility;
    if (visibility === "COMPARTILHADO" && toStatus === "RASCUNHO") throw new DomainRuleError("DRAFT_NOT_SHAREABLE", "Contrato em rascunho nao pode ser compartilhado.");
    await s.tx.contract.updateMany({
      where: { id: contractId, clientId: ctx.clientId },
      data: {
        ...(patch.title !== undefined ? { title: patch.title.trim() } : {}),
        ...(patch.startsOn !== undefined ? { startsOn: patch.startsOn ? new Date(`${patch.startsOn}T00:00:00Z`) : null } : {}),
        ...(patch.endsOn !== undefined ? { endsOn: patch.endsOn ? new Date(`${patch.endsOn}T00:00:00Z`) : null } : {}),
        ...(signingUrl !== undefined ? { signingUrl } : {}),
        status: toStatus,
        visibility,
        ...(patch.signedOn !== undefined ? { signedOn: patch.signedOn ? new Date(`${patch.signedOn}T00:00:00Z`) : null } : {}),
        ...(patch.signedBy !== undefined ? { signedBy: patch.signedBy?.trim() || null } : {}),
        ...(evidence !== undefined ? { signedEvidenceUrl: evidence } : {}),
        updatedAt: new Date(),
      },
    });
    await recordAudit(s, { action: "contract.updated", entityType: "contract", entityId: contractId, diff: { fields: Object.keys(patch).filter((k) => k !== "signedEvidenceUrl" && k !== "signingUrl"), from: c.status, to: toStatus, visibilityTo: visibility } });
    if (visibility === "COMPARTILHADO" && c.visibility !== "COMPARTILHADO") {
      await notify(s.tx, { clientId: ctx.clientId, audience: "CLIENT_OWNERS", type: "CONTRACT_SHARED", excludeUserId: ctx.userId, target: { kind: "contract", id: contractId }, detail: c.title });
    }
    return { id: contractId, status: toStatus, visibility };
  });
}
