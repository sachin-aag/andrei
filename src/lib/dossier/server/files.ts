import { and, asc, eq, isNull, ne, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import {
  attachmentAssets,
  dossierDocuments,
  dossierDocumentVersions,
  dossierFolders,
  dossierSlotAssignments,
  reportAttachments,
  type DossierRow,
} from "@/db/schema";
import { finalizeReportAttachment } from "@/lib/attachments/finalize-report-attachment";
import { canonicalAttachmentMime, resolveAttachmentKind } from "@/lib/attachments/file-types";
import { getAttachmentLimits } from "@/lib/attachments/limits";
import { reserveAttachmentUpload } from "@/lib/attachments/reserve-upload";
import { syncAssetProcessing } from "@/lib/attachments/sync-asset-processing";
import { auditActorFromUser, recordAuditEvent } from "@/lib/audit";
import type { WorkspaceUser } from "@/lib/auth/workspace-user";
import {
  dossierFileDisplayState,
  folderSegments,
  readStateForFinalizeError,
  UNSUPPORTED_DOSSIER_FILE_MESSAGE,
} from "@/lib/dossier/file-status";
import type { DossierFileDto, DossierFolderDto, DossierRegisterRowDto } from "@/lib/dossier/dto";
import { slotDisplayLabel } from "@/lib/dossier/catalogue/slots";
import { touchDossier } from "@/lib/dossier/server/dossiers";
import { getAttachmentStorage } from "@/lib/storage/attachments";

/** Create (or reuse) the folder chain for a relative path; returns the leaf folder id. */
export async function ensureDossierFolderPath(
  dossierId: string,
  segments: readonly string[]
): Promise<string | null> {
  let parentId: string | null = null;
  for (const name of segments) {
    const parentMatch: SQL = parentId == null ? isNull(dossierFolders.parentId) : eq(dossierFolders.parentId, parentId);
    const [existing]: { id: string }[] = await db
      .select({ id: dossierFolders.id })
      .from(dossierFolders)
      .where(and(eq(dossierFolders.dossierId, dossierId), parentMatch, eq(dossierFolders.name, name)))
      .limit(1);
    if (existing) {
      parentId = existing.id;
      continue;
    }
    const [created]: { id: string }[] = await db
      .insert(dossierFolders)
      .values({ dossierId, parentId, name })
      .onConflictDoNothing()
      .returning({ id: dossierFolders.id });
    if (created) {
      parentId = created.id;
      continue;
    }
    // Lost a race with a parallel upload of a sibling file: read the winner.
    const [winner]: { id: string }[] = await db
      .select({ id: dossierFolders.id })
      .from(dossierFolders)
      .where(and(eq(dossierFolders.dossierId, dossierId), parentMatch, eq(dossierFolders.name, name)))
      .limit(1);
    if (!winner) throw new Error(`Could not create folder ${name}`);
    parentId = winner.id;
  }
  return parentId;
}

export type ReserveDossierFileResult =
  | { ok: true; versionId: string; uploadUrl: string | null }
  | { ok: false; status: 400 | 409 | 429 | 500; error: string };

/**
 * Registers one uploaded file. Unsupported types are recorded straight
 * away as "could not read" (no bytes stored); supported ones get an asset
 * on the dossier's holder report and a resumable upload URL.
 */
export async function reserveDossierFile(input: {
  user: WorkspaceUser;
  dossier: DossierRow;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  relativePath: string;
  origin: string | null;
}): Promise<ReserveDossierFileResult> {
  const { user, dossier } = input;
  if (!dossier.holderReportId) {
    return { ok: false, status: 409, error: "Dossier has no ingest holder" };
  }
  const folderId = await ensureDossierFolderPath(dossier.id, folderSegments(input.relativePath));
  const kind = resolveAttachmentKind({ filename: input.filename, mimeType: input.mimeType });

  if (!kind) {
    const [version] = await db
      .insert(dossierDocumentVersions)
      .values({
        dossierId: dossier.id,
        folderId,
        relativePath: input.relativePath,
        filename: input.filename,
        mimeType: input.mimeType || "application/octet-stream",
        sizeBytes: input.sizeBytes,
        readState: "unsupported",
        readError: UNSUPPORTED_DOSSIER_FILE_MESSAGE,
        uploadedBy: user.id,
      })
      .returning({ id: dossierDocumentVersions.id });
    await touchDossier(dossier.id);
    return { ok: true, versionId: version!.id, uploadUrl: null };
  }

  const limits = getAttachmentLimits();
  if (input.sizeBytes > limits.maxAttachmentBytes) {
    const [version] = await db
      .insert(dossierDocumentVersions)
      .values({
        dossierId: dossier.id,
        folderId,
        relativePath: input.relativePath,
        filename: input.filename,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        readState: "failed",
        readError: `File is larger than the ${Math.round(limits.maxAttachmentBytes / 1_000_000)} MB limit`,
        uploadedBy: user.id,
      })
      .returning({ id: dossierDocumentVersions.id });
    return { ok: true, versionId: version!.id, uploadUrl: null };
  }

  const mimeType = canonicalAttachmentMime({ filename: input.filename, mimeType: input.mimeType }) ?? input.mimeType;
  const reserved = await reserveAttachmentUpload({
    reportId: dossier.holderReportId,
    folderId: null,
    filename: input.filename,
    mimeType,
    sizeBytes: input.sizeBytes,
    uploadedById: user.id,
    dossierId: dossier.id,
  });
  if (!reserved.ok) return { ok: false, status: reserved.status, error: reserved.error };

  const [version] = await db
    .insert(dossierDocumentVersions)
    .values({
      dossierId: dossier.id,
      assetId: reserved.assetId,
      folderId,
      relativePath: input.relativePath,
      filename: input.filename,
      mimeType,
      sizeBytes: input.sizeBytes,
      uploadedBy: user.id,
    })
    .returning({ id: dossierDocumentVersions.id });

  try {
    const uploadUrl = await getAttachmentStorage().createResumableUpload({
      objectKey: reserved.stagingObjectKey,
      contentType: mimeType,
      sizeBytes: input.sizeBytes,
      origin: input.origin ?? undefined,
    });
    return { ok: true, versionId: version!.id, uploadUrl };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not create upload URL";
    await markDossierFileFailed(version!.id, message);
    return { ok: false, status: 500, error: message };
  }
}

export async function markDossierFileFailed(versionId: string, message: string): Promise<void> {
  const [version] = await db
    .update(dossierDocumentVersions)
    .set({ readState: readStateForFinalizeError(message), readError: message })
    .where(eq(dossierDocumentVersions.id, versionId))
    .returning({ assetId: dossierDocumentVersions.assetId });
  if (version?.assetId) {
    await syncAssetProcessing(version.assetId, {
      processingStatus: "failed",
      processingProgress: 0,
      processingError: message,
    });
  }
}

export type FinalizeDossierFileResult =
  | { ok: true; versionId: string; duplicateOf: string | null }
  | { ok: false; status: number; error: string };

/**
 * Validates and promotes the staged bytes (shared report-attachment
 * finalize), starts ingest, then collapses byte-identical files: the
 * duplicate's path is recorded on the first version (Module 2: exact
 * duplicate in two folders → keep one, record both paths).
 */
export async function finalizeDossierFile(input: {
  user: WorkspaceUser;
  dossier: DossierRow;
  versionId: string;
}): Promise<FinalizeDossierFileResult> {
  const { user, dossier, versionId } = input;
  const [version] = await db
    .select()
    .from(dossierDocumentVersions)
    .where(and(eq(dossierDocumentVersions.id, versionId), eq(dossierDocumentVersions.dossierId, dossier.id)))
    .limit(1);
  if (!version || version.deletedAt) return { ok: false, status: 404, error: "Not found" };
  if (!version.assetId || !dossier.holderReportId) {
    return { ok: false, status: 409, error: "Nothing to finalize for this file" };
  }

  const [attachment] = await db
    .select({ id: reportAttachments.id })
    .from(reportAttachments)
    .where(
      and(eq(reportAttachments.reportId, dossier.holderReportId), eq(reportAttachments.assetId, version.assetId))
    )
    .limit(1);
  if (!attachment) return { ok: false, status: 404, error: "Upload record not found" };

  const response = await finalizeReportAttachment({
    user,
    reportId: dossier.holderReportId,
    attachmentId: attachment.id,
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    const message = body.error ?? "Could not read this file";
    await markDossierFileFailed(versionId, message);
    return { ok: false, status: response.status, error: message };
  }

  const [asset] = await db
    .select({ sha256: attachmentAssets.sha256 })
    .from(attachmentAssets)
    .where(eq(attachmentAssets.id, version.assetId))
    .limit(1);
  const sha256 = asset?.sha256 ?? "";

  const duplicate = sha256
    ? (
        await db
          .select({ id: dossierDocumentVersions.id })
          .from(dossierDocumentVersions)
          .where(
            and(
              eq(dossierDocumentVersions.dossierId, dossier.id),
              eq(dossierDocumentVersions.sha256, sha256),
              ne(dossierDocumentVersions.id, versionId),
              isNull(dossierDocumentVersions.deletedAt)
            )
          )
          .orderBy(asc(dossierDocumentVersions.uploadedAt))
          .limit(1)
      )[0]
    : undefined;

  if (duplicate) {
    await db
      .update(dossierDocumentVersions)
      .set({ extraPaths: sql`array_append(${dossierDocumentVersions.extraPaths}, ${version.relativePath})` })
      .where(eq(dossierDocumentVersions.id, duplicate.id));
    await db
      .update(dossierDocumentVersions)
      .set({ sha256, readState: "ok", deletedAt: new Date() })
      .where(eq(dossierDocumentVersions.id, versionId));
  } else {
    await db
      .update(dossierDocumentVersions)
      .set({ sha256, readState: "ok" })
      .where(eq(dossierDocumentVersions.id, versionId));
  }

  await recordAuditEvent({
    actor: auditActorFromUser(user),
    action: "dossier_file_added",
    entityType: "dossier",
    entityId: dossier.id,
    summary: duplicate
      ? `Duplicate file recorded: ${version.relativePath}`
      : `File added to dossier: ${version.relativePath}`,
    newValue: { versionId, relativePath: version.relativePath, sha256, duplicateOf: duplicate?.id ?? null },
  });
  await touchDossier(dossier.id);
  return { ok: true, versionId, duplicateOf: duplicate?.id ?? null };
}

export async function listDossierFiles(dossierId: string): Promise<{
  files: DossierFileDto[];
  folders: DossierFolderDto[];
  register: DossierRegisterRowDto[];
}> {
  const [rows, folders, documents, assignments] = await Promise.all([
    db
      .select({
        version: dossierDocumentVersions,
        assetStatus: attachmentAssets.processingStatus,
        assetError: attachmentAssets.processingError,
        pageCount: attachmentAssets.pageCount,
      })
      .from(dossierDocumentVersions)
      .leftJoin(attachmentAssets, eq(attachmentAssets.id, dossierDocumentVersions.assetId))
      .where(and(eq(dossierDocumentVersions.dossierId, dossierId), isNull(dossierDocumentVersions.deletedAt)))
      .orderBy(asc(dossierDocumentVersions.relativePath)),
    db
      .select({ id: dossierFolders.id, parentId: dossierFolders.parentId, name: dossierFolders.name })
      .from(dossierFolders)
      .where(eq(dossierFolders.dossierId, dossierId))
      .orderBy(asc(dossierFolders.name)),
    db.select().from(dossierDocuments).where(eq(dossierDocuments.dossierId, dossierId)).orderBy(asc(dossierDocuments.docNumber)),
    db
      .select({ versionId: dossierSlotAssignments.versionId, slotKey: dossierSlotAssignments.slotKey, state: dossierSlotAssignments.state })
      .from(dossierSlotAssignments)
      .where(eq(dossierSlotAssignments.dossierId, dossierId)),
  ]);

  const docById = new Map(documents.map((doc) => [doc.id, doc]));
  const liveVersions = rows.map((row) => row.version);
  const register: DossierRegisterRowDto[] = documents
    .map((doc) => {
      const versions = liveVersions.filter((version) => version.documentId === doc.id);
      const current = versions.find((version) => version.id === doc.currentVersionId);
      const slotKeys = [
        ...new Set(
          assignments
            .filter((a) => a.versionId === doc.currentVersionId && a.state !== "rejected")
            .map((a) => a.slotKey)
        ),
      ];
      return {
        documentId: doc.id,
        docNumber: doc.docNumber,
        title: doc.title,
        currentRevision: current?.revision ?? null,
        currentIssueDate: current?.issueDate ?? null,
        versionCount: versions.length,
        slotLabels: slotKeys.map((key) => slotDisplayLabel(key)),
      };
    })
    .filter((row) => row.versionCount > 0);

  return {
    folders,
    register,
    files: rows.map(({ version, assetStatus, assetError, pageCount }) => {
      const state = dossierFileDisplayState({ readState: version.readState, assetStatus });
      const doc = version.documentId ? docById.get(version.documentId) : undefined;
      return {
        id: version.id,
        relativePath: version.relativePath,
        extraPaths: version.extraPaths,
        filename: version.filename,
        mimeType: version.mimeType,
        folderId: version.folderId,
        sizeBytes: version.sizeBytes,
        pageCount,
        state,
        error: state === "could_not_read" ? (version.readError ?? assetError ?? "Could not read this file") : null,
        uploadedAt: version.uploadedAt.toISOString(),
        docNumber: doc?.docNumber ?? null,
        revision: version.revision,
        versionStatus: doc ? (doc.currentVersionId === version.id ? "current" : "superseded") : null,
      };
    }),
  };
}
