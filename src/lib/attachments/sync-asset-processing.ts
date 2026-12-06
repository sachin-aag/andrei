import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  attachmentAssets,
  reportAttachments,
  type AttachmentProcessingStatus,
} from "@/db/schema";
import {
  resolveAttachmentFields,
  type ResolvedAttachmentFields,
} from "@/lib/attachments/resolve-attachment";

type ProcessingPatch = {
  processingStatus?: AttachmentProcessingStatus;
  processingProgress?: number;
  processingPage?: number | null;
  processingError?: string | null;
  pageCount?: number | null;
  sha256?: string;
  gcsGeneration?: string | null;
  crc32c?: string | null;
  sizeBytes?: number;
  activeIngestRunId?: string | null;
};

export async function syncAssetProcessing(
  assetId: string,
  patch: ProcessingPatch
): Promise<void> {
  // Report uploads join the vault once indexed; dossier files never do.
  const next =
    patch.processingStatus === "ready"
      ? { ...patch, listedInLibrary: sql<boolean>`${sql.identifier("dossier_id")} is null` }
      : patch;
  await db
    .update(attachmentAssets)
    .set(next)
    .where(eq(attachmentAssets.id, assetId));

  await db
    .update(reportAttachments)
    .set(patch)
    .where(eq(reportAttachments.assetId, assetId));
}

/**
 * The documents list reads ingest fields from the linked vault asset. A
 * report-link-only write leaves the bar stuck at the last asset value.
 */
export async function patchLinkedProcessing(
  attachmentId: string,
  assetId: string | null | undefined,
  patch: ProcessingPatch
): Promise<void> {
  if (assetId) {
    await syncAssetProcessing(assetId, patch);
    return;
  }
  await db
    .update(reportAttachments)
    .set(patch)
    .where(eq(reportAttachments.id, attachmentId));
}

export async function loadAssetForAttachment(
  attachment: Pick<typeof reportAttachments.$inferSelect, "assetId">
) {
  if (!attachment.assetId) return null;
  const [asset] = await db
    .select()
    .from(attachmentAssets)
    .where(eq(attachmentAssets.id, attachment.assetId))
    .limit(1);
  return asset ?? null;
}

export async function loadResolvedReportAttachment(
  reportId: string,
  attachmentId: string
): Promise<{
  row: typeof reportAttachments.$inferSelect;
  resolved: ResolvedAttachmentFields;
} | null> {
  const [row] = await db
    .select()
    .from(reportAttachments)
    .where(
      and(
        eq(reportAttachments.id, attachmentId),
        eq(reportAttachments.reportId, reportId),
        isNull(reportAttachments.deletedAt)
      )
    )
    .limit(1);
  if (!row) return null;

  const asset = await loadAssetForAttachment(row);
  return { row, resolved: resolveAttachmentFields(row, asset) };
}
