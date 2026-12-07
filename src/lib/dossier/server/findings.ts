import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { dossierFindings, dossierSnapshots, dossierStagedFixes, workspaceUsers, type DossierRow, type DossierSnapshotRow } from "@/db/schema";
import { auditActorFromUser, recordAuditEvent } from "@/lib/audit";
import type { WorkspaceUser } from "@/lib/auth/workspace-user";
import { getCatalogueRow, parseCatalogueRef } from "@/lib/dossier/catalogue";
import { activeFrameworks, MARKETS, type Market } from "@/lib/dossier/frameworks";
import { parseStoredScope } from "@/lib/dossier/scope";
import { DOSSIER_CHECKS, getCheck } from "@/lib/dossier/catalogue/checks";
import type {
  DossierCheckSummaryDto,
  DossierComparisonDto,
  DossierFindingDto,
  DossierFindingsDto,
  DossierSnapshotDto,
} from "@/lib/dossier/dto";
import { loadDossierQueue } from "@/lib/dossier/server/queue";
import { failAbandonedSnapshots } from "@/lib/dossier/server/snapshot";
import { loadSnapshotDiff, workingChangesSince } from "@/lib/dossier/server/snapshot-diff";
import { attestationContentHash, loadAttestations } from "@/lib/dossier/server/attestations";

/** Stored markets; findings frozen before plan 2 have none and were EU-only. */
function marketsOf(stored: readonly string[]): Market[] {
  const markets = MARKETS.filter((m) => stored.includes(m));
  return markets.length ? markets : ["eu"];
}

const SEVERITY_ORDER = { high: 0, medium: 1, low: 2 } as const;

function snapshotDto(row: DossierSnapshotRow, names: Map<string, string>): DossierSnapshotDto {
  return {
    id: row.id,
    seq: row.seq,
    label: row.label,
    status: row.status,
    error: row.error,
    createdAt: row.createdAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
    createdByName: names.get(row.createdBy) ?? null,
    fileCount: row.versionIds.length,
    ruleSetVersion: row.ruleSetVersion,
    catalogueVersion: row.catalogueVersion,
    modelId: row.modelId,
    checkRuns: row.checkRuns,
    versionIds: row.versionIds,
    scope: row.scope,
  };
}

/** Latest complete snapshot (or the one asked for) with its findings, grouped data for the UI. */
export async function loadDossierFindings(dossier: DossierRow, snapshotId?: string): Promise<DossierFindingsDto> {
  await failAbandonedSnapshots(dossier.id);
  const snapshots = await db
    .select()
    .from(dossierSnapshots)
    .where(eq(dossierSnapshots.dossierId, dossier.id))
    .orderBy(desc(dossierSnapshots.seq));
  const userIds = [...new Set(snapshots.map((s) => s.createdBy))];
  const users = userIds.length
    ? await db.select({ id: workspaceUsers.id, name: workspaceUsers.name }).from(workspaceUsers).where(inArray(workspaceUsers.id, userIds))
    : [];
  const names = new Map(users.map((u) => [u.id, u.name]));
  const selected =
    (snapshotId && snapshots.find((s) => s.id === snapshotId)) ||
    snapshots.find((s) => s.status === "complete") ||
    null;
  const latestComplete = snapshots.find((s) => s.status === "complete") ?? null;
  const [rows, diffView, staged, changedSinceSnapshot] = selected
    ? await Promise.all([
        db.select().from(dossierFindings).where(eq(dossierFindings.snapshotId, selected.id)),
        selected.status === "complete" ? loadSnapshotDiff(dossier, { to: selected.id }) : null,
        db
          .select({ fingerprint: dossierStagedFixes.fingerprint, versionId: dossierStagedFixes.versionId })
          .from(dossierStagedFixes)
          .where(eq(dossierStagedFixes.dossierId, dossier.id)),
        selected.id === latestComplete?.id ? workingChangesSince(dossier.id, selected) : [],
      ])
    : [[], null, [], []];
  const diff = diffView?.diff ?? null;
  const changes = new Map<string, "new" | "reopened" | "still_open">([
    ...(diff?.added.map((f) => [f.fingerprint, "new"] as const) ?? []),
    ...(diff?.reopened.map((f) => [f.fingerprint, "reopened"] as const) ?? []),
    ...(diff?.stillOpen.map(({ finding }) => [finding.fingerprint, "still_open"] as const) ?? []),
  ]);
  const comparison: DossierComparisonDto | null =
    diff && diffView?.from
      ? {
          previous: { id: diffView.from.id, seq: diffView.from.seq, label: diffView.from.label },
          closed: diff.verified.map(({ finding, closedBy }) => ({
            fingerprint: finding.fingerprint,
            checkId: finding.checkId,
            severity: finding.severity,
            title: finding.title,
            closedBy:
              closedBy.map((c) => `${c.docNumber} ${c.fromRevision ? `rev ${c.fromRevision} → ` : ""}rev ${c.toRevision ?? "?"}`).join(", ") ||
              null,
          })),
          documents: diff.documents,
        }
      : null;
  // A fix applies to a document version the snapshot froze; a fix for an older revision does not count.
  const stagedByFingerprint = new Map<string, string[]>();
  for (const s of staged) {
    if (!selected?.versionIds.includes(s.versionId)) continue;
    stagedByFingerprint.set(s.fingerprint, [...(stagedByFingerprint.get(s.fingerprint) ?? []), s.versionId]);
  }
  const findings: DossierFindingDto[] = rows
    .map((row) => ({
      id: row.id,
      checkId: row.checkId,
      subjectKey: row.subjectKey,
      checkLabel: getCheck(row.checkId)?.label ?? row.checkId,
      severity: row.severity as DossierFindingDto["severity"],
      kind: row.kind,
      method: row.method as DossierFindingDto["method"],
      needsExpert: row.needsExpert,
      title: row.title,
      message: row.message,
      referenceValue: row.referenceValue,
      citations: row.citations,
      docNumbers: row.docNumbers,
      catalogueRefs: row.catalogueRefs.map((ref) => {
        const { framework, id } = parseCatalogueRef(ref);
        const catalogueRow = getCatalogueRow(ref);
        return { ref, id, framework, requirement: catalogueRow?.requirement ?? "", sourceRef: catalogueRow?.sourceRef ?? "", link: catalogueRow?.link ?? "" };
      }),
      markets: marketsOf(row.markets),
      state: row.state,
      reviewerName: row.reviewerName,
      reviewNote: row.reviewNote,
      reviewedAt: row.reviewedAt?.toISOString() ?? null,
      change: changes.get(row.fingerprint) ?? null,
      fixVersionIds: stagedByFingerprint.get(row.fingerprint) ?? [],
      resolution: row.resolution
        ? { choice: row.resolution.choice, label: row.resolution.label, action: row.resolution.action, byName: row.resolution.byName, at: row.resolution.at }
        : null,
    }))
    .sort(
      (a, b) =>
        a.checkId.localeCompare(b.checkId, undefined, { numeric: true }) ||
        SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
        a.title.localeCompare(b.title)
    );

  const runs = new Map(selected?.checkRuns.map((run) => [run.checkId, run]) ?? []);
  // Checks of the frameworks this snapshot (or, before one, the scope) is checked against.
  const frameworks = activeFrameworks(parseStoredScope(selected?.scope ?? dossier.scope));
  const checkIds = [
    ...new Set([...DOSSIER_CHECKS.filter((c) => c.frameworks.some((f) => frameworks.includes(f))).map((c) => c.id), ...findings.map((f) => f.checkId)]),
  ];
  const checks: DossierCheckSummaryDto[] = checkIds.map((checkId) => {
    const definition = getCheck(checkId);
    const ofCheck = findings.filter((f) => f.checkId === checkId);
    const run = runs.get(checkId);
    return {
      checkId,
      label: definition?.label ?? checkId,
      release: definition?.release ?? 1,
      method: definition?.method ?? "rule",
      findings: ofCheck.length,
      open: ofCheck.filter((f) => f.state === "open" || f.state === "confirmed").length,
      bySeverity: {
        high: ofCheck.filter((f) => f.severity === "high").length,
        medium: ofCheck.filter((f) => f.severity === "medium").length,
        low: ofCheck.filter((f) => f.severity === "low").length,
      },
      skipped: selected && !run ? "Not run in this snapshot." : (run?.skipped ?? null),
      error: run?.error ?? null,
    };
  });

  const queue = await loadDossierQueue(dossier);
  const attestations = selected ? await loadAttestations(selected.id) : [];
  const attestationCurrent =
    selected && attestations[0]
      ? attestationContentHash({ snapshotId: selected.id, versionIds: selected.versionIds, findings: rows }) === attestations[0].contentHash
      : null;
  return {
    attestations,
    attestationCurrent,
    scopeConfirmed: dossier.scopeConfirmedAt != null,
    latestSnapshotId: latestComplete?.id ?? null,
    snapshot: selected ? snapshotDto(selected, names) : null,
    snapshots: snapshots.map((s) => snapshotDto(s, names)),
    checks,
    findings,
    unconfirmedFiles: queue.summary.toConfirm,
    changedSinceSnapshot,
    comparison,
  };
}

export const reviewActionSchema = z
  .object({
    action: z.enum(["confirm", "reject", "accept_risk", "reopen"]),
    note: z.string().trim().max(2000).default(""),
    reviewerName: z.string().trim().max(200).default(""),
  })
  .superRefine((value, ctx) => {
    if (value.action === "reject" && value.note.length < 5) {
      ctx.addIssue({ code: "custom", path: ["note"], message: "Say why the finding is wrong (at least a few words)." });
    }
    if (value.action === "accept_risk") {
      if (value.reviewerName.length < 2) {
        ctx.addIssue({ code: "custom", path: ["reviewerName"], message: "Accepting a risk needs the name of the person who accepts it." });
      }
      if (value.note.length < 5) {
        ctx.addIssue({ code: "custom", path: ["note"], message: "Give the reason the risk is acceptable." });
      }
    }
  });

export type ReviewAction = z.infer<typeof reviewActionSchema>;

const STATE_FOR_ACTION = {
  confirm: "confirmed",
  reject: "rejected",
  accept_risk: "accepted_risk",
  reopen: "open",
} as const;

export async function reviewFinding(input: {
  user: WorkspaceUser;
  dossier: DossierRow;
  findingId: string;
  action: ReviewAction;
}): Promise<{ ok: true } | { ok: false; status: 404 | 409; error: string }> {
  const { user, dossier, findingId, action } = input;
  const [row] = await db
    .select()
    .from(dossierFindings)
    .where(and(eq(dossierFindings.id, findingId), eq(dossierFindings.dossierId, dossier.id)))
    .limit(1);
  if (!row) return { ok: false, status: 404, error: "Finding not found" };
  // Reviews carry forward from the latest snapshot only; an older one is a read-only record.
  const [latest] = await db
    .select({ id: dossierSnapshots.id })
    .from(dossierSnapshots)
    .where(and(eq(dossierSnapshots.dossierId, dossier.id), eq(dossierSnapshots.status, "complete")))
    .orderBy(desc(dossierSnapshots.seq))
    .limit(1);
  if (latest?.id !== row.snapshotId) {
    return { ok: false, status: 409, error: "This is an earlier snapshot. Review findings on the latest one." };
  }
  const state = STATE_FOR_ACTION[action.action];
  const reopen = state === "open";
  await db
    .update(dossierFindings)
    .set({
      state,
      reviewerId: reopen ? null : user.id,
      reviewerName: reopen ? null : action.reviewerName || user.name,
      reviewNote: reopen ? null : action.note || null,
      reviewedAt: reopen ? null : new Date(),
    })
    .where(eq(dossierFindings.id, row.id));
  await recordAuditEvent({
    actor: auditActorFromUser(user),
    action: "dossier_finding_reviewed",
    entityType: "dossier",
    entityId: dossier.id,
    summary: `${row.checkId} "${row.title}": ${row.state} → ${state}${action.reviewerName ? ` (by ${action.reviewerName})` : ""}`,
    oldValue: { state: row.state, reviewerName: row.reviewerName, reviewNote: row.reviewNote },
    newValue: { state, reviewerName: action.reviewerName || user.name, reviewNote: action.note },
    metadata: { findingId: row.id, fingerprint: row.fingerprint, snapshotId: row.snapshotId },
  });
  return { ok: true };
}
