import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { attachmentAssets, documentPages } from "@/db/schema";
import { docxVersionText, type VersionText } from "@/lib/dossier/docx-text";
import { getAttachmentStorage } from "@/lib/storage/attachments";

/**
 * Plain text of one dossier file version for classification and scope
 * pre-fill. DOCX is read directly (body + page headers/footers, which hold
 * doc control such as "Rev. C" on the mock IFU); PDF uses the ingested
 * page transcripts. Cached by content hash.
 */


export type { VersionText };

const EMPTY: VersionText = { body: "", headers: "", firstPage: "", source: "none" };
const CACHE_LIMIT = 300;
const cache = new Map<string, VersionText>();

function remember(key: string, value: VersionText): VersionText {
  if (cache.size >= CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(key, value);
  return value;
}

export async function loadVersionText(version: {
  assetId: string | null;
  mimeType: string;
  sha256: string;
}): Promise<VersionText> {
  if (!version.assetId) return EMPTY;
  const cacheKey = version.sha256 ? `${version.sha256}:${version.mimeType}` : null;
  if (cacheKey && cache.has(cacheKey)) return cache.get(cacheKey)!;

  const [asset] = await db
    .select({
      permanentObjectKey: attachmentAssets.permanentObjectKey,
      activeIngestRunId: attachmentAssets.activeIngestRunId,
      processingStatus: attachmentAssets.processingStatus,
    })
    .from(attachmentAssets)
    .where(eq(attachmentAssets.id, version.assetId))
    .limit(1);
  if (!asset) return EMPTY;

  let result = EMPTY;
  if (version.mimeType.includes("wordprocessingml")) {
    try {
      const buffer = await getAttachmentStorage().readObjectBuffer(asset.permanentObjectKey);
      result = await docxVersionText(buffer);
    } catch {
      result = EMPTY;
    }
  } else if (version.mimeType === "application/pdf" && asset.activeIngestRunId) {
    const pages = await db
      .select({ pageNumber: documentPages.pageNumber, transcript: documentPages.transcript })
      .from(documentPages)
      .where(and(eq(documentPages.assetId, version.assetId), eq(documentPages.ingestRunId, asset.activeIngestRunId)))
      .orderBy(asc(documentPages.pageNumber));
    const body = pages.map((page) => page.transcript).join("\n");
    result = { body, headers: "", firstPage: pages[0]?.transcript ?? body.slice(0, 3000), source: "pdf_transcript" };
  }
  // Only cache PDFs once ingest has produced pages.
  if (cacheKey && (result.source === "docx" || result.body)) return remember(cacheKey, result);
  return result;
}
