import type { AttachmentProcessingStatus, DossierReadState } from "@/db/schema";

/**
 * One display state per uploaded file, combining the dossier read state
 * with the shared asset ingest status. Module 2: nothing is rejected
 * silently, so every failure lands in "could_not_read" with a reason.
 */
export type DossierFileDisplayState = "uploading" | "processing" | "ready" | "could_not_read";

export function dossierFileDisplayState(input: {
  readState: DossierReadState;
  assetStatus: AttachmentProcessingStatus | null;
}): DossierFileDisplayState {
  if (input.readState === "unsupported" || input.readState === "encrypted" || input.readState === "failed") {
    return "could_not_read";
  }
  switch (input.assetStatus) {
    case null:
    case "uploading":
    case "validating":
      return "uploading";
    case "queued":
    case "processing":
      return "processing";
    case "ready":
      return input.readState === "ok" ? "ready" : "processing";
    case "failed":
      return "could_not_read";
  }
}

/** Read state for a finalize failure message (encrypted files are listed, not guessed). */
export function readStateForFinalizeError(message: string): Extract<DossierReadState, "encrypted" | "failed"> {
  return /encrypt|password/i.test(message) ? "encrypted" : "failed";
}

/** Finder / Explorer metadata and zip junk that are never user documents. */
export function isIgnorableDossierPath(relativePath: string): boolean {
  const parts = relativePath.replaceAll("\\", "/").split("/");
  if (parts.some((part) => part === "__MACOSX")) return true;
  const name = (parts[parts.length - 1] ?? "").toLowerCase();
  return (
    name === ".ds_store" ||
    name === "thumbs.db" ||
    name === "desktop.ini" ||
    name.startsWith("._") ||
    name.startsWith("~$")
  );
}

/** Folder segments of a relative path (drops the filename and empty parts). */
export function folderSegments(relativePath: string): string[] {
  const parts = relativePath
    .replaceAll("\\", "/")
    .split("/")
    .map((part) => part.trim())
    .filter((part) => part && part !== "." && part !== "..");
  return parts.slice(0, -1);
}

export const UNSUPPORTED_DOSSIER_FILE_MESSAGE =
  "Not a supported file type. The checker reads PDF, Word (.docx), Excel (.xlsx) and CSV. Convert legacy .doc/.xls files or images to PDF and upload again.";
