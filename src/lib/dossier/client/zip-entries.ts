import PizZip from "pizzip";
import { isIgnorableDossierPath } from "@/lib/dossier/file-status";

/**
 * Unpacks a dossier zip in the browser into uploadable files, keeping each
 * entry's path under a root folder named after the zip. Nested zips are
 * unpacked (depth 2). Zip-bomb limits are checked against the central
 * directory before anything is inflated.
 */

export type DossierUploadItem = { file: File; relativePath: string };

export const DOSSIER_ZIP_LIMITS = {
  maxEntries: 5000,
  maxTotalUncompressedBytes: 4 * 1024 * 1024 * 1024,
  maxCompressionRatio: 200,
  ratioMinUncompressedBytes: 10 * 1024 * 1024,
  maxDepth: 2,
} as const;

const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv",
};

export function mimeForFilename(filename: string): string {
  const extension = filename.toLowerCase().split(".").pop() ?? "";
  return MIME_BY_EXTENSION[extension] ?? "";
}

export function isZipFile(file: Pick<File, "name" | "type">): boolean {
  return file.name.toLowerCase().endsWith(".zip") || file.type === "application/zip" || file.type === "application/x-zip-compressed";
}

type SizedZipObject = PizZip.ZipObject & {
  _data?: { uncompressedSize?: number; compressedSize?: number };
};

export function assertDossierZipLimits(zip: PizZip, label: string): void {
  const entries = Object.values(zip.files) as SizedZipObject[];
  if (entries.length > DOSSIER_ZIP_LIMITS.maxEntries) {
    throw new Error(`${label} has more than ${DOSSIER_ZIP_LIMITS.maxEntries} entries`);
  }
  let total = 0;
  for (const entry of entries) {
    const size = entry._data?.uncompressedSize ?? 0;
    const compressed = entry._data?.compressedSize ?? 0;
    total += size;
    if (
      size > DOSSIER_ZIP_LIMITS.ratioMinUncompressedBytes &&
      compressed > 0 &&
      size / compressed > DOSSIER_ZIP_LIMITS.maxCompressionRatio
    ) {
      throw new Error(`${label} contains a suspiciously compressed entry (${entry.name})`);
    }
  }
  if (total > DOSSIER_ZIP_LIMITS.maxTotalUncompressedBytes) {
    throw new Error(`${label} expands to more than 4 GB`);
  }
}

function stripZipExtension(name: string): string {
  return name.replace(/\.zip$/i, "");
}

export function unpackDossierZip(
  data: ArrayBuffer | Uint8Array,
  rootPath: string,
  depth = 1
): DossierUploadItem[] {
  const zip = new PizZip(data);
  assertDossierZipLimits(zip, rootPath);
  const items: DossierUploadItem[] = [];
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    const entryPath = entry.name.replaceAll("\\", "/").replace(/^\/+/, "");
    const relativePath = `${rootPath}/${entryPath}`;
    if (isIgnorableDossierPath(relativePath)) continue;
    const filename = entryPath.split("/").pop() ?? entryPath;
    const bytes = entry.asUint8Array();
    if (filename.toLowerCase().endsWith(".zip") && depth < DOSSIER_ZIP_LIMITS.maxDepth) {
      items.push(...unpackDossierZip(bytes, stripZipExtension(relativePath), depth + 1));
      continue;
    }
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    items.push({
      file: new File([copy], filename, { type: mimeForFilename(filename) }),
      relativePath,
    });
  }
  return items;
}

/** Expands any zips among picked / dropped files; other files pass through. */
export async function expandDossierUploadItems(
  items: readonly DossierUploadItem[]
): Promise<DossierUploadItem[]> {
  const expanded: DossierUploadItem[] = [];
  for (const item of items) {
    if (isIgnorableDossierPath(item.relativePath)) continue;
    if (!isZipFile(item.file)) {
      expanded.push(item);
      continue;
    }
    const buffer = await item.file.arrayBuffer();
    expanded.push(...unpackDossierZip(buffer, stripZipExtension(item.relativePath)));
  }
  return expanded;
}
