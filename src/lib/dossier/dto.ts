import type { DossierPermission } from "@/lib/dossier/access";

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
