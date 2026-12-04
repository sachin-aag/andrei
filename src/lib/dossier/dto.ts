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
  { key: "findings", label: "Findings", href: "/findings" },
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
  docNumber: string | null;
  revision: string | null;
  /** current / superseded within its logical document; null until classified. */
  versionStatus: "current" | "superseded" | null;
};

export type DossierRegisterRowDto = {
  documentId: string;
  docNumber: string | null;
  title: string;
  currentRevision: string | null;
  currentIssueDate: string | null;
  versionCount: number;
  slotLabels: string[];
};

/** Folder in the uploaded layout. */
export type DossierFolderDto = { id: string; parentId: string | null; name: string };


export type DossierAssignmentDto = {
  id: string;
  slotKey: string;
  slotLabel: string;
  confidence: number;
  state: "auto_accepted" | "queued" | "confirmed" | "rejected";
  method: "rule" | "llm" | "user";
  evidenceQuote: string;
  sectionAnchor: string | null;
};

export type DossierQueueFileDto = {
  versionId: string;
  filename: string;
  relativePath: string;
  docNumber: string | null;
  title: string | null;
  revision: string | null;
  issueDate: string | null;
  status: "current" | "superseded" | "unidentified";
  assignments: DossierAssignmentDto[];
};

export type DossierQueueConflictDto = {
  key: string;
  kind: string;
  docNumber: string | null;
  detail: string;
  versions: { id: string; filename: string; revision: string | null }[];
};

export type DossierSlotStateDto = {
  key: string;
  label: string;
  group: string;
  impact: number;
  applicability: "required" | "if_present";
  state: "present" | "queued" | "missing" | "missing_confirmed" | "not_applicable";
  reason: string | null;
  files: { versionId: string; filename: string; sectionAnchor: string | null }[];
};

export type DossierQueueDto = {
  summary: {
    files: number;
    autoAcceptedFiles: number;
    /** Uploaded files that could not be read (not sorted, listed on Documents). */
    unreadable: number;
    toConfirm: number;
    unclassified: number;
    openConflicts: number;
    scopeConfirmed: boolean;
    deviceClass: string | null;
  };
  conflicts: DossierQueueConflictDto[];
  files: DossierQueueFileDto[];
  slots: DossierSlotStateDto[];
  notApplicableByScope: { key: string; label: string }[];
};

export type DossierCitationDto = {
  versionId: string;
  docNumber: string | null;
  filename: string;
  section: string | null;
  quote: string;
  value?: string;
  role: "deviation" | "reference" | "context";
};

export type DossierFindingState = "open" | "confirmed" | "rejected" | "accepted_risk";

export type DossierFindingDto = {
  id: string;
  checkId: string;
  checkLabel: string;
  severity: "high" | "medium" | "low";
  kind: string;
  method: "rule" | "llm";
  needsExpert: boolean;
  title: string;
  message: string;
  referenceValue: string | null;
  citations: DossierCitationDto[];
  docNumbers: string[];
  catalogueRefs: { id: string; requirement: string; sourceRef: string; link: string }[];
  state: DossierFindingState;
  reviewerName: string | null;
  reviewNote: string | null;
  reviewedAt: string | null;
};

export type DossierSnapshotDto = {
  id: string;
  seq: number;
  label: string;
  status: "running" | "complete" | "failed";
  error: string | null;
  createdAt: string;
  completedAt: string | null;
  createdByName: string | null;
  fileCount: number;
  ruleSetVersion: string;
  catalogueVersion: string;
  modelId: string | null;
  checkRuns: { checkId: string; findings: number; skipped: string | null; error: string | null }[];
};

export type DossierCheckSummaryDto = {
  checkId: string;
  label: string;
  release: number;
  method: string;
  findings: number;
  open: number;
  bySeverity: Record<"high" | "medium" | "low", number>;
  skipped: string | null;
  error: string | null;
};

export type DossierFindingsDto = {
  snapshot: DossierSnapshotDto | null;
  snapshots: DossierSnapshotDto[];
  checks: DossierCheckSummaryDto[];
  findings: DossierFindingDto[];
  /** Files still waiting in the confirmation queue when the snapshot was taken (now). */
  unconfirmedFiles: number;
};
