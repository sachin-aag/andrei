import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { dossierDocumentVersions, dossierFindings, dossierSnapshots, dossierStagedFixes, type DossierRow } from "@/db/schema";
import type { WorkspaceUser } from "@/lib/auth/workspace-user";
import type { Citation } from "@/lib/dossier/engine/types";
import { draftPatch, referenceCitations, type PatchPlan } from "@/lib/dossier/patch/draft";
import { dossierLlmRunner } from "@/lib/dossier/server/llm";
import { fixComposes, loadWorkingCopy, stageFix } from "@/lib/dossier/server/staged-fixes";

export type PatchReferenceOption = { key: string; label: string; quotes: string[] };

export type PatchOptionsResult = {
  available: boolean;
  reason: string | null;
  target: { versionId: string; label: string; filename: string; revision: string | null } | null;
  references: PatchReferenceOption[];
  /** Why the other direction (changing the references to match) is not offered. */
  inverse: string | null;
  /** This finding's fix, when it is already in the working copy. */
  staged: { id: string; createdByName: string; createdAt: string } | null;
  /** Other fixes already applied to the same document (the draft builds on them). */
  otherFixes: number;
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
  const deviation = finding.citations.find((c) => c.role === "deviation") ?? null;
  const [version] = deviation
    ? await db
        .select()
        .from(dossierDocumentVersions)
        .where(and(eq(dossierDocumentVersions.id, deviation.versionId), eq(dossierDocumentVersions.dossierId, dossier.id), isNull(dossierDocumentVersions.deletedAt)))
        .limit(1)
    : [];
  return { finding, isLatest: latest?.id === finding.snapshotId, deviation, version: version ?? null };
}

export async function patchOptions(dossier: DossierRow, findingId: string): Promise<PatchOptionsResult | null> {
  const ctx = await loadContext(dossier, findingId);
  if (!ctx) return null;
  const { finding, deviation, version } = ctx;
  const references = new Map<string, PatchReferenceOption>();
  for (const c of referenceCitations(finding.citations as Citation[], deviation)) {
    const option = references.get(label(c)) ?? { key: label(c), label: label(c), quotes: [] };
    option.quotes.push(c.quote);
    references.set(label(c), option);
  }
  const target = version && deviation ? { versionId: version.id, label: label(deviation), filename: version.filename, revision: version.revision } : null;
  const reason = !ctx.isLatest
    ? "Fixes are drafted from the latest snapshot."
    : finding.state !== "confirmed"
      ? "Confirm the finding first: fixes are drafted only for findings a reviewer accepted."
      : !deviation || !version
        ? "The finding does not point at one document passage to change."
        : !version.mimeType.includes(DOCX)
          ? "The document to change is not a Word file; fixes are drafted for DOCX only."
          : references.size === 0 && !finding.referenceValue
            ? "There is no reference passage to align the document with."
            : null;
  const refLabels = [...references.keys()].join(", ");
  const fixes = version
    ? await db
        .select({ id: dossierStagedFixes.id, fingerprint: dossierStagedFixes.fingerprint, createdByName: dossierStagedFixes.createdByName, createdAt: dossierStagedFixes.createdAt })
        .from(dossierStagedFixes)
        .where(eq(dossierStagedFixes.versionId, version.id))
    : [];
  const own = fixes.find((f) => f.fingerprint === finding.fingerprint);
  return {
    staged: own ? { id: own.id, createdByName: own.createdByName, createdAt: own.createdAt.toISOString() } : null,
    otherFixes: fixes.filter((f) => f !== own).length,
    available: reason == null,
    reason,
    target,
    references: [...references.values()],
    inverse:
      target && references.size > 0
        ? `Making ${refLabels} match ${target.label} would change ${finding.kind === "unsupported_claim" ? "the evidence to back a claim" : "a result or claim in the reference"}. That needs evidence, not an edit, so it stays a finding for an expert to resolve.`
        : null,
  };
}

export type BuildPatchResult =
  | { ok: true; plan: PatchPlan; target: NonNullable<PatchOptionsResult["target"]>; stagedId: string | null }
  | { ok: false; status: 400 | 404 | 409; error: string };

/**
 * Drafts the fix for a confirmed finding against the chosen references, on
 * the document as the other applied fixes left it. With `stage`, the fix is
 * applied to the working copy (downloaded later from the Viewer).
 */
export async function buildPatch(input: {
  user: WorkspaceUser;
  dossier: DossierRow;
  findingId: string;
  references: string[];
  stage: boolean;
}): Promise<BuildPatchResult> {
  const options = await patchOptions(input.dossier, input.findingId);
  if (!options) return { ok: false, status: 404, error: "Finding not found" };
  if (!options.available || !options.target) return { ok: false, status: 409, error: options.reason ?? "No fix can be drafted" };
  const ctx = (await loadContext(input.dossier, input.findingId))!;
  const chosen = new Set(input.references.length ? input.references : options.references.map((r) => r.key));
  const references = referenceCitations(ctx.finding.citations as Citation[], ctx.deviation).filter((c) => chosen.has(label(c)));
  if (references.length === 0 && !ctx.finding.referenceValue) return { ok: false, status: 400, error: "Choose at least one reference." };

  const copy = await loadWorkingCopy(ctx.version!, { exceptFingerprint: ctx.finding.fingerprint });
  const plan = await draftPatch({
    finding: { ...ctx.finding, citations: ctx.finding.citations as Citation[] },
    target: { docNumber: options.target.label, filename: options.target.filename, paragraphs: copy.composition.working },
    references,
    llm: await dossierLlmRunner(input.user.id),
  });
  if (!input.stage || plan.edits.length === 0) return { ok: true, plan, target: options.target, stagedId: null };

  const edits = plan.edits.map((e) =>
    e.kind === "delete_row"
      ? { kind: "delete_row" as const, paragraph: e.paragraph, reason: e.reason }
      : { kind: "replace" as const, paragraph: e.paragraph, find: e.find!, replace: e.replace!, reason: e.reason }
  );
  const composes = fixComposes(copy, edits);
  if (!composes.ok) return { ok: false, status: 409, error: `This fix no longer fits the working copy: ${composes.reason}. Draft it again.` };
  const { id } = await stageFix({
    user: input.user,
    dossier: input.dossier,
    finding: ctx.finding,
    versionId: options.target.versionId,
    method: plan.method,
    edits,
    references: [...chosen],
    targetLabel: options.target.label,
  });
  return { ok: true, plan, target: options.target, stagedId: id };
}
