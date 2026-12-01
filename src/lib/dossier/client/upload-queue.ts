import { uploadPdfResumable } from "@/lib/attachments/upload-client";
import type { DossierUploadItem } from "@/lib/dossier/client/zip-entries";

/**
 * Uploads dossier files with a small concurrency cap: reserve (server
 * records the file and its path) → resumable byte upload → finalize
 * (validate, promote, ingest). Unreadable types are recorded without bytes.
 */

export type DossierUploadProgress = {
  total: number;
  done: number;
  failed: number;
  current: string | null;
};

const CONCURRENCY = 3;

async function postJson<T>(url: string, body: unknown, method = "POST"): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error ?? `Request failed (${response.status})`);
  return data;
}

async function uploadOne(dossierId: string, item: DossierUploadItem): Promise<void> {
  const reserved = await postJson<{ versionId?: string; uploadUrl?: string | null; ignored?: boolean }>(
    `/api/dossiers/${dossierId}/files`,
    {
      filename: item.file.name,
      mimeType: item.file.type,
      sizeBytes: item.file.size,
      relativePath: item.relativePath,
    }
  );
  if (reserved.ignored || !reserved.versionId || !reserved.uploadUrl) return;

  try {
    await uploadPdfResumable({
      uploadUrl: reserved.uploadUrl,
      file: item.file,
      contentType: item.file.type || "application/octet-stream",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Upload failed";
    await postJson(
      `/api/dossiers/${dossierId}/files/${reserved.versionId}`,
      { uploadFailed: true, error: message },
      "PATCH"
    ).catch(() => undefined);
    throw error;
  }

  // Finalize failures are recorded server-side as "could not read".
  await postJson(`/api/dossiers/${dossierId}/files/${reserved.versionId}/finalize`, {});
}

export async function uploadDossierItems(
  dossierId: string,
  items: readonly DossierUploadItem[],
  onProgress: (progress: DossierUploadProgress) => void
): Promise<DossierUploadProgress> {
  const progress: DossierUploadProgress = { total: items.length, done: 0, failed: 0, current: null };
  onProgress({ ...progress });
  let next = 0;

  async function worker() {
    while (next < items.length) {
      const item = items[next++]!;
      progress.current = item.relativePath;
      onProgress({ ...progress });
      try {
        await uploadOne(dossierId, item);
      } catch {
        progress.failed += 1;
      }
      progress.done += 1;
      onProgress({ ...progress });
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker));
  progress.current = null;
  onProgress({ ...progress });
  return progress;
}
