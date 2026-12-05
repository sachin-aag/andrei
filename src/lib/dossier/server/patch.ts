import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { attachmentAssets, dossierDocumentVersions, dossierFindings, dossierSnapshots, type DossierRow } from "@/db/schema";
import { auditActorFromUser, recordAuditEvent } from "@/lib/audit";
import type { WorkspaceUser } from "@/lib/auth/workspace-user";
import type { Citation } from "@/lib/dossier/engine/types";
import { applyDocxPatch, listDocxParagraphs } from "@/lib/dossier/patch/docx-patch";
import { draftPatch, referenceCitations, type PatchPlan } from "@/lib/dossier/patch/draft";
import { dossierLlmRunner } from "@/lib/dossier/server/llm";
import { getAttachmentStorage } from "@/lib/storage/attachments";

export type PatchReferenceOption = { key: string; label: string; quotes: string[] };

export type PatchOptionsResult = {
  available: boolean;
  reason: string | null;
  target: { versionId: string; label: string; filename: string; revision: string | null } | null;
  references: PatchReferenceOption[];
  /** Why the other direction (changing the references to match) is not offered. */
  inverse: string | null;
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
  return {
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

async function readVersionBuffer(assetId: string): Promise<Buffer> {
  const [asset] = await db.select({ key: attachmentAssets.permanentObjectKey }).from(attachmentAssets).where(eq(attachmentAssets.id, assetId)).limit(1);
  if (!asset) throw new Error("The file is no longer stored");
  return getAttachmentStorage().readObjectBuffer(asset.key);
}

export type BuildPatchResult =
  | { ok: true; plan: PatchPlan; target: NonNullable<PatchOptionsResult["target"]>; file: { buffer: Buffer; filename: string } | null }
  | { ok: false; status: 400 | 404 | 409; error: string };

/** Drafts (and, for a download, applies) the fix for a confirmed finding against the chosen references. */
export async function buildPatch(input: {
  user: WorkspaceUser;
  dossier: DossierRow;
  findingId: string;
  references: string[];
  download: boolean;
}): Promise<BuildPatchResult> {
  const options = await patchOptions(input.dossier, input.findingId);
  if (!options) return { ok: false, status: 404, error: "Finding not found" };
  if (!options.available || !options.target) return { ok: false, status: 409, error: options.reason ?? "No fix can be drafted" };
  const ctx = (await loadContext(input.dossier, input.findingId))!;
  const chosen = new Set(input.references.length ? input.references : options.references.map((r) => r.key));
  const references = referenceCitations(ctx.finding.citations as Citation[], ctx.deviation).filter((c) => chosen.has(label(c)));
  if (references.length === 0 && !ctx.finding.referenceValue) return { ok: false, status: 400, error: "Choose at least one reference." };

  const buffer = await readVersionBuffer(ctx.version!.assetId!);
  const plan = await draftPatch({
    finding: { ...ctx.finding, citations: ctx.finding.citations as Citation[] },
    target: { docNumber: options.target.label, filename: options.target.filename, paragraphs: listDocxParagraphs(buffer) },
    references,
    llm: await dossierLlmRunner(input.user.id),
  });
  if (!input.download || plan.edits.length === 0) return { ok: true, plan, target: options.target, file: null };

  const refLabels = [...new Set(references.map(label))].join(", ") || "the reference value";
  const aiDrafted = plan.method === "llm";
  const result = applyDocxPatch(buffer, plan.edits, {
    author: aiDrafted ? "Andrei (AI-drafted)" : "Andrei",
    date: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    comment: `${aiDrafted ? "AI-generated text (EU AI Act Art. 50(2)): drafted by Andrei" : "Drafted by Andrei"} to resolve ${ctx.finding.checkId} "${ctx.finding.title}", with ${refLabels} as the reference. Review before accepting.`,
  });
  const filename = options.target.filename.replace(/\.docx$/i, "") + `_andrei-fix_${ctx.finding.checkId}.docx`;
  await recordAuditEvent({
    actor: auditActorFromUser(input.user),
    action: "dossier_patch_generated",
    entityType: "dossier",
    entityId: input.dossier.id,
    summary: `Tracked-change fix for ${ctx.finding.checkId} "${ctx.finding.title}" in ${options.target.label} (${result.applied} change${result.applied === 1 ? "" : "s"}, ${aiDrafted ? "AI-drafted" : "rule"})`,
    newValue: { edits: plan.edits.map((e) => ({ kind: e.kind, before: e.before, after: e.after })), references: [...chosen] },
    metadata: { findingId: ctx.finding.id, fingerprint: ctx.finding.fingerprint, versionId: options.target.versionId, method: plan.method, skipped: result.skipped.length },
  });
  return { ok: true, plan, target: options.target, file: { buffer: result.buffer, filename } };
}
