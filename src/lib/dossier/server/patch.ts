import { and, desc, eq, inArray, isNull, notInArray } from "drizzle-orm";
import { db } from "@/db";
import {
  dossierDocumentVersions,
  dossierFindings,
  dossierSnapshots,
  dossierStagedFixes,
  type DossierFindingResolution,
  type DossierRow,
} from "@/db/schema";
import { auditActorFromUser, recordAuditEvent } from "@/lib/audit";
import type { WorkspaceUser } from "@/lib/auth/workspace-user";
import type { Citation } from "@/lib/dossier/engine/types";
import { defaultChoice, findingForTarget, fixChoices, type FixChoice } from "@/lib/dossier/patch/choices";
import { draftPatch, type PatchFinding, type PatchPlan } from "@/lib/dossier/patch/draft";
import { dossierLlmRunner } from "@/lib/dossier/server/llm";
import { fixComposes, loadWorkingCopy, removeStagedFix, stageFix } from "@/lib/dossier/server/staged-fixes";

export type PatchTargetOption = {
  versionId: string;
  label: string;
  filename: string | null;
  revision: string | null;
  /** Why no fix can be drafted for this document (not DOCX, no longer stored), or null. */
  reason: string | null;
  /** This finding's fix in that document's working copy. */
  staged: { id: string; createdByName: string; createdAt: string } | null;
  /** Other findings' fixes already in the same working copy (the draft builds on them). */
  otherFixes: number;
};

export type PatchChoiceOption = Omit<FixChoice, "targets" | "references"> & {
  targets: PatchTargetOption[];
  /** The passages the targets must agree with, for the reviewer to read. */
  references: { label: string; quote: string }[];
};

export type PatchOptionsResult = {
  /** False when nothing can be decided yet (an earlier snapshot, or the finding is not confirmed). */
  available: boolean;
  reason: string | null;
  choices: PatchChoiceOption[];
  /** The reviewer's saved choice, else the engine's own. */
  chosen: string;
  resolution: DossierFindingResolution | null;
};

const DOCX = "wordprocessingml";
const label = (c: Pick<Citation, "docNumber" | "filename">) => c.docNumber ?? c.filename;

async function loadContext(dossier: DossierRow, findingId: string) {
  const [finding] = await db
    .select()
    .from(dossierFindings)
    .where(and(eq(dossierFindings.id, findingId), eq(dossierFindings.dossierId, dossier.id)))
    .limit(1);
  if (!finding) return null;
  const [latest] = await db
    .select({ id: dossierSnapshots.id })
    .from(dossierSnapshots)
    .where(and(eq(dossierSnapshots.dossierId, dossier.id), eq(dossierSnapshots.status, "complete")))
    .orderBy(desc(dossierSnapshots.seq))
    .limit(1);
  const patchFinding: PatchFinding = { ...finding, citations: finding.citations as Citation[] };
  const choices = fixChoices(patchFinding);
  return { finding, patchFinding, choices, isLatest: latest?.id === finding.snapshotId };
}

function findingReason(ctx: NonNullable<Awaited<ReturnType<typeof loadContext>>>): string | null {
  if (!ctx.isLatest) return "Fixes are drafted from the latest snapshot.";
  if (ctx.finding.state !== "confirmed") return "Confirm the finding first: fixes are drafted only for findings a reviewer accepted.";
  return null;
}

export async function patchOptions(dossier: DossierRow, findingId: string): Promise<PatchOptionsResult | null> {
  const ctx = await loadContext(dossier, findingId);
  if (!ctx) return null;
  const versionIds = [...new Set(ctx.choices.flatMap((c) => c.targets.map((t) => t.versionId)))];
  const [versions, fixes] = versionIds.length
    ? await Promise.all([
        db
          .select()
          .from(dossierDocumentVersions)
          .where(and(inArray(dossierDocumentVersions.id, versionIds), eq(dossierDocumentVersions.dossierId, dossier.id), isNull(dossierDocumentVersions.deletedAt))),
        db
          .select({
            id: dossierStagedFixes.id,
            versionId: dossierStagedFixes.versionId,
            fingerprint: dossierStagedFixes.fingerprint,
            createdByName: dossierStagedFixes.createdByName,
            createdAt: dossierStagedFixes.createdAt,
          })
          .from(dossierStagedFixes)
          .where(inArray(dossierStagedFixes.versionId, versionIds)),
      ])
    : [[], []];
  const byId = new Map(versions.map((v) => [v.id, v]));
  const saved = ctx.finding.resolution && ctx.choices.some((c) => c.key === ctx.finding.resolution!.choice) ? ctx.finding.resolution : null;
  return {
    available: findingReason(ctx) == null,
    reason: findingReason(ctx),
    chosen: saved?.choice ?? defaultChoice(ctx.choices).key,
    resolution: ctx.finding.resolution ?? null,
    choices: ctx.choices.map((choice) => ({
      ...choice,
      references: choice.references.filter((c) => c.role !== "context").map((c) => ({ label: label(c), quote: c.quote })),
      targets: choice.targets.map((target) => {
        const version = byId.get(target.versionId);
        const own = fixes.find((f) => f.versionId === target.versionId && f.fingerprint === ctx.finding.fingerprint);
        return {
          versionId: target.versionId,
          label: target.label,
          filename: version?.filename ?? null,
          revision: version?.revision ?? null,
          reason: !version
            ? "This document is no longer in the dossier."
            : !version.mimeType.includes(DOCX)
              ? "Not a Word file: fixes are drafted for DOCX only."
              : choice.references.length === 0 && !choice.value
                ? "There is no passage to align it with."
                : null,
          staged: own ? { id: own.id, createdByName: own.createdByName, createdAt: own.createdAt.toISOString() } : null,
          otherFixes: fixes.filter((f) => f.versionId === target.versionId && f !== own).length,
        };
      }),
    })),
  };
}

/**
 * Keeps the reviewer's choice on the finding. Fixes this finding staged in
 * documents the new choice no longer changes are taken out of the working copies.
 */
export async function saveResolution(input: {
  user: WorkspaceUser;
  dossier: DossierRow;
  findingId: string;
  choice: string;
}): Promise<{ ok: true; removedFixes: number } | { ok: false; status: 404 | 409 | 400; error: string }> {
  const ctx = await loadContext(input.dossier, input.findingId);
  if (!ctx) return { ok: false, status: 404, error: "Finding not found" };
  const reason = findingReason(ctx);
  if (reason) return { ok: false, status: 409, error: reason };
  const choice = ctx.choices.find((c) => c.key === input.choice);
  if (!choice) return { ok: false, status: 400, error: "Unknown choice" };

  const keep = choice.action === "edit" ? choice.targets.map((t) => t.versionId) : [];
  const stale = await db
    .select({ id: dossierStagedFixes.id })
    .from(dossierStagedFixes)
    .where(
      and(
        eq(dossierStagedFixes.dossierId, input.dossier.id),
        eq(dossierStagedFixes.fingerprint, ctx.finding.fingerprint),
        keep.length ? notInArray(dossierStagedFixes.versionId, keep) : undefined
      )
    );
  for (const fix of stale) await removeStagedFix(input.user, input.dossier, fix.id);

  if (ctx.finding.resolution?.choice !== choice.key) {
    const resolution: DossierFindingResolution = {
      choice: choice.key,
      label: choice.label,
      action: choice.action,
      byId: input.user.id,
      byName: input.user.name,
      at: new Date().toISOString(),
    };
    await db.update(dossierFindings).set({ resolution }).where(eq(dossierFindings.id, ctx.finding.id));
    await recordAuditEvent({
      actor: auditActorFromUser(input.user),
      action: "dossier_finding_resolved",
      entityType: "dossier",
      entityId: input.dossier.id,
      summary: `${ctx.finding.checkId} "${ctx.finding.title}": ${choice.label}${choice.engineDefault ? "" : " (overrides the check's assumption)"}`,
      oldValue: ctx.finding.resolution ?? null,
      newValue: resolution,
      metadata: { findingId: ctx.finding.id, fingerprint: ctx.finding.fingerprint, snapshotId: ctx.finding.snapshotId, removedFixes: stale.length },
    });
  }
  return { ok: true, removedFixes: stale.length };
}

export type BuildPatchResult =
  | { ok: true; plan: PatchPlan; target: PatchTargetOption; stagedId: string | null }
  | { ok: false; status: 400 | 404 | 409; error: string };

/**
 * Drafts the fix one document needs under the chosen side, on the document
 * as the other applied fixes left it. With `stage`, the choice is saved and
 * the fix is applied to that document's working copy (downloaded later from the Viewer).
 */
export async function buildPatch(input: {
  user: WorkspaceUser;
  dossier: DossierRow;
  findingId: string;
  choice: string | null;
  targetVersionId: string | null;
  stage: boolean;
}): Promise<BuildPatchResult> {
  const options = await patchOptions(input.dossier, input.findingId);
  if (!options) return { ok: false, status: 404, error: "Finding not found" };
  if (!options.available) return { ok: false, status: 409, error: options.reason ?? "No fix can be drafted" };
  const ctx = (await loadContext(input.dossier, input.findingId))!;
  const choice = ctx.choices.find((c) => c.key === (input.choice ?? options.chosen));
  if (!choice) return { ok: false, status: 400, error: "Unknown choice" };
  if (choice.action !== "edit") return { ok: false, status: 400, error: "This choice changes no document." };
  const target = choice.targets.find((t) => t.versionId === (input.targetVersionId ?? choice.targets[0]?.versionId));
  const targetOption = options.choices.find((c) => c.key === choice.key)?.targets.find((t) => t.versionId === target?.versionId);
  if (!target || !targetOption) return { ok: false, status: 400, error: "That document is not changed by this choice." };
  if (targetOption.reason) return { ok: false, status: 409, error: targetOption.reason };

  const [version] = await db.select().from(dossierDocumentVersions).where(eq(dossierDocumentVersions.id, target.versionId)).limit(1);
  const finding = findingForTarget(ctx.patchFinding, choice, target);
  const references = choice.engineDefault ? choice.references : finding.citations.filter((c) => c.role === "reference");
  const copy = await loadWorkingCopy(version!, { exceptFingerprint: ctx.finding.fingerprint });
  const plan = await draftPatch({
    finding,
    target: { docNumber: target.label, filename: version!.filename, paragraphs: copy.composition.working },
    references,
    llm: await dossierLlmRunner(input.user.id),
  });
  if (!input.stage || plan.edits.length === 0) return { ok: true, plan, target: targetOption, stagedId: null };

  const edits = plan.edits.map((e) =>
    e.kind === "delete_row"
      ? { kind: "delete_row" as const, paragraph: e.paragraph, reason: e.reason }
      : { kind: "replace" as const, paragraph: e.paragraph, find: e.find!, replace: e.replace!, reason: e.reason }
  );
  const composes = fixComposes(copy, edits);
  if (!composes.ok) return { ok: false, status: 409, error: `This fix no longer fits the working copy: ${composes.reason}. Draft it again.` };
  const saved = await saveResolution({ user: input.user, dossier: input.dossier, findingId: ctx.finding.id, choice: choice.key });
  if (!saved.ok) return saved;
  const { id } = await stageFix({
    user: input.user,
    dossier: input.dossier,
    finding: ctx.finding,
    versionId: target.versionId,
    method: plan.method,
    edits,
    references: [...new Set(references.map(label))],
    targetLabel: target.label,
  });
  return { ok: true, plan, target: targetOption, stagedId: id };
}

/** Takes this finding's fix out of one document's working copy, or out of all of them. */
export async function removeFindingFixes(user: WorkspaceUser, dossier: DossierRow, findingId: string, versionId: string | null): Promise<number | null> {
  const [finding] = await db
    .select({ fingerprint: dossierFindings.fingerprint })
    .from(dossierFindings)
    .where(and(eq(dossierFindings.id, findingId), eq(dossierFindings.dossierId, dossier.id)))
    .limit(1);
  if (!finding) return null;
  // Fixes are keyed by fingerprint: one staged on an earlier snapshot's row of the same finding counts.
  const rows = await db
    .select({ id: dossierStagedFixes.id })
    .from(dossierStagedFixes)
    .where(
      and(
        eq(dossierStagedFixes.dossierId, dossier.id),
        eq(dossierStagedFixes.fingerprint, finding.fingerprint),
        versionId ? eq(dossierStagedFixes.versionId, versionId) : undefined
      )
    );
  for (const row of rows) await removeStagedFix(user, dossier, row.id);
  return rows.length;
}
