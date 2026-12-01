import type { DossierPermission } from "@/lib/dossier/access";
import type { DossierFileDisplayState } from "@/lib/dossier/file-status";

/** Client-safe dossier shapes (no DB imports). */

export type DossierSummaryDto = {
  id: string;
  name: string;
  ownerId: string;
  ownerName: string | null;
  deviceClass: string | null;
  fileCount: number;
  createdAt: string;
  updatedAt: string;
  permission: Exclude<DossierPermission, "none">;
};

export const DOSSIER_TABS = [
  { key: "overview", label: "Overview", href: "" },
  { key: "scope", label: "Scope", href: "/scope" },
  { key: "documents", label: "Documents", href: "/documents" },
  { key: "queue", label: "Confirmation queue", href: "/queue" },
] as const;

export type DossierTabKey = (typeof DOSSIER_TABS)[number]["key"];

export function dossierHref(dossierId: string, tab: DossierTabKey = "overview"): string {
  const entry = DOSSIER_TABS.find((t) => t.key === tab);
  return `/dossiers/${dossierId}${entry?.href ?? ""}`;
}

export type DossierFileDto = {
  id: string;
  relativePath: string;
  extraPaths: string[];
  filename: string;
  folderId: string | null;
  sizeBytes: number;
  pageCount: number | null;
  state: DossierFileDisplayState;
  error: string | null;
  uploadedAt: string;
};

/** Folder in the uploaded layout. */
export type DossierFolderDto = { id: string; parentId: string | null; name: string };

