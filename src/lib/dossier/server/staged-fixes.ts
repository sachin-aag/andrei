import { and, asc, eq, inArray, isNull, ne } from "drizzle-orm";
import { db } from "@/db";
import {
  attachmentAssets,
  dossierDocuments,
  dossierDocumentVersions,
  dossierStagedFixes,
  type DossierRow,
  type DossierStagedFixRow,
  type StagedFixEdit,
} from "@/db/schema";
import { auditActorFromUser, recordAuditEvent } from "@/lib/audit";
import type { WorkspaceUser } from "@/lib/auth/workspace-user";
import { composeFixes, type Composition } from "@/lib/dossier/patch/compose";
import { applyParagraphRewrites, listDocxParagraphs, type DocxParagraph } from "@/lib/dossier/patch/docx-patch";
import type { StagedFixDto } from "@/lib/dossier/dto";
import { getAttachmentStorage } from "@/lib/storage/attachments";

/**
 * The working copy of a document (P9b): the fixes a reviewer applied, on top
 * of the uploaded DOCX, kept until they download it from the Viewer. Each
 * fix is drafted against the text the earlier fixes left, so they combine.
 */


export async function readVersionBuffer(assetId: string): Promise<Buffer> {
  const [asset] = await db.select({ key: attachmentAssets.permanentObjectKey }).from(attachmentAssets).where(eq(attachmentAssets.id, assetId)).limit(1);
  if (!asset) throw new Error("The file is no longer stored");
  return getAttachmentStorage().readObjectBuffer(asset.key);
}

async function fixesForVersion(versionId: string, exceptFingerprint?: string): Promise<DossierStagedFixRow[]> {
  return db
    .select()
    .from(dossierStagedFixes)
    .where(and(eq(dossierStagedFixes.versionId, versionId), exceptFingerprint ? ne(dossierStagedFixes.fingerprint, exceptFingerprint) : undefined))
    .orderBy(asc(dossierStagedFixes.createdAt));
}

export type WorkingCopy = {
  original: Buffer;
  paragraphs: DocxParagraph[];
  fixes: DossierStagedFixRow[];
  composition: Composition;
};

/** The document with its applied fixes, optionally leaving one finding's fix out (to redraft it). */
export async function loadWorkingCopy(version: { id: string; assetId: string | null }, options: { exceptFingerprint?: string } = {}): Promise<WorkingCopy> {
  if (!version.assetId) throw new Error("The file is no longer stored");
  const original = await readVersionBuffer(version.assetId);
  const paragraphs = listDocxParagraphs(original);
  const fixes = await fixesForVersion(version.id, options.exceptFingerprint);
  const composition = composeFixes(paragraphs, fixes.map((f) => ({ id: f.id, edits: f.edits })));
  return { original, paragraphs, fixes, composition };
}

/** True when the new fix combines cleanly with the ones already applied. */
export function fixComposes(copy: WorkingCopy, edits: StagedFixEdit[]): { ok: true } | { ok: false; reason: string } {
  const result = composeFixes(copy.paragraphs, [...copy.fixes.map((f) => ({ id: f.id, edits: f.edits })), { id: "new", edits }]);
  const broken = result.broken.find((b) => b.fixId === "new");
  return broken ? { ok: false, reason: broken.reason } : { ok: true };
}

export async function stageFix(input: {
  user: WorkspaceUser;
  dossier: DossierRow;
  finding: { id: string; fingerprint: string; checkId: string; title: string };
  versionId: string;
  method: "rule" | "llm";
  edits: StagedFixEdit[];
  references: string[];
  targetLabel: string;
}): Promise<{ id: string }> {
  const id = await db.transaction(async (tx) => {
    // One fix per finding and document: applying again replaces it. A choice may
    // change several documents, so the finding's fixes in other documents stay.
    await tx
      .delete(dossierStagedFixes)
      .where(and(eq(dossierStagedFixes.versionId, input.versionId), eq(dossierStagedFixes.fingerprint, input.finding.fingerprint)));
    await tx
      .delete(dossierStagedFixes)
      .where(and(eq(dossierStagedFixes.versionId, input.versionId), eq(dossierStagedFixes.findingId, input.finding.id)));
    const [row] = await tx
      .insert(dossierStagedFixes)
      .values({
        dossierId: input.dossier.id,
        findingId: input.finding.id,
        fingerprint: input.finding.fingerprint,
        checkId: input.finding.checkId,
        title: input.finding.title,
        versionId: input.versionId,
        method: input.method,
        edits: input.edits,
        references: input.references,
        createdBy: input.user.id,
        createdByName: input.user.name,
      })
      .returning({ id: dossierStagedFixes.id });
    return row!.id;
  });
  await recordAuditEvent({
    actor: auditActorFromUser(input.user),
    action: "dossier_fix_staged",
    entityType: "dossier",
    entityId: input.dossier.id,
    summary: `Applied the fix for ${input.finding.checkId} "${input.finding.title}" to the working copy of ${input.targetLabel} (${input.edits.length} change${input.edits.length === 1 ? "" : "s"}, ${input.method === "llm" ? "AI-drafted" : "rule"})`,
    newValue: { edits: input.edits, references: input.references },
    metadata: { fixId: id, findingId: input.finding.id, fingerprint: input.finding.fingerprint, versionId: input.versionId, method: input.method },
  });
  return { id };
}

export async function removeStagedFix(user: WorkspaceUser, dossier: DossierRow, fixId: string): Promise<boolean> {
  const [row] = await db
    .delete(dossierStagedFixes)
    .where(and(eq(dossierStagedFixes.id, fixId), eq(dossierStagedFixes.dossierId, dossier.id)))
    .returning();
  if (!row) return false;
  await recordAuditEvent({
    actor: auditActorFromUser(user),
    action: "dossier_fix_removed",
    entityType: "dossier",
    entityId: dossier.id,
    summary: `Removed the fix for ${row.checkId} "${row.title}" from the working copy`,
    oldValue: { edits: row.edits },
    metadata: { fixId: row.id, findingId: row.findingId, fingerprint: row.fingerprint, versionId: row.versionId },
  });
  return true;
}

/** Every applied fix in the dossier, with whether it still applies. */
export async function listStagedFixes(dossierId: string): Promise<StagedFixDto[]> {
  const rows = await db.select().from(dossierStagedFixes).where(eq(dossierStagedFixes.dossierId, dossierId)).orderBy(asc(dossierStagedFixes.createdAt));
  if (rows.length === 0) return [];
  const versionIds = [...new Set(rows.map((r) => r.versionId))];
  const versions = await db
    .select({ id: dossierDocumentVersions.id, assetId: dossierDocumentVersions.assetId, current: dossierDocuments.currentVersionId })
    .from(dossierDocumentVersions)
    .leftJoin(dossierDocuments, eq(dossierDocuments.id, dossierDocumentVersions.documentId))
    .where(and(inArray(dossierDocumentVersions.id, versionIds), isNull(dossierDocumentVersions.deletedAt)));
  const problems = new Map<string, string>();
  for (const version of versions) {
    if (version.current !== version.id) continue;
    const copy = await loadWorkingCopy(version).catch(() => null);
    for (const b of copy?.composition.broken ?? []) problems.set(b.fixId, b.reason);
  }
  const currentIds = new Set(versions.filter((v) => v.current === v.id).map((v) => v.id));
  return rows.map((row) => ({
    id: row.id,
    findingId: row.findingId,
    fingerprint: row.fingerprint,
    checkId: row.checkId,
    title: row.title,
    versionId: row.versionId,
    method: row.method as StagedFixDto["method"],
    createdByName: row.createdByName,
    createdAt: row.createdAt.toISOString(),
    edits: row.edits.length,
    status: !currentIds.has(row.versionId) ? "outdated" : problems.has(row.id) ? "broken" : "applied",
    problem: !currentIds.has(row.versionId) ? "A newer revision of the document was uploaded since." : (problems.get(row.id) ?? null),
  }));
}

/** The tracked-change DOCX of the working copy: one change per paragraph, a comment naming the findings it resolves. */
export function workingCopyDocx(copy: WorkingCopy): { buffer: Buffer; applied: number } {
  const byId = new Map(copy.fixes.map((f) => [f.id, f]));
  const date = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const rewrites = copy.composition.paragraphs.map((p) => {
    const fixes = p.fixIds.map((id) => byId.get(id)!).filter(Boolean);
    const aiDrafted = fixes.some((f) => f.method === "llm");
    const author = aiDrafted ? "Andrei (AI-drafted)" : "Andrei";
    const resolves = fixes.map((f) => `${f.checkId} "${f.title}"`).join("; ");
    const comment = `${aiDrafted ? "AI-generated text (EU AI Act Art. 50(2)): drafted by Andrei" : "Drafted by Andrei"} to resolve ${resolves}. Review before accepting.`;
    return p.deleteRow ? { paragraph: p.index, deleteRow: true as const, author, comment } : { paragraph: p.index, hunks: p.hunks, author, comment };
  });
  const result = applyParagraphRewrites(copy.original, rewrites, date);
  return { buffer: result.buffer, applied: copy.composition.applied.length };
}
