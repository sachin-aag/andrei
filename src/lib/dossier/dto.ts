import { FRAMEWORK_LABEL, type Framework, type Market } from "@/lib/dossier/frameworks";
import type { DocumentChange } from "@/lib/dossier/snapshot-diff";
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
  { key: "documents", label: "Documents", href: "/documents" },
  { key: "scope", label: "Scope", href: "/scope" },
  { key: "queue", label: "Confirmation queue", href: "/queue" },
  { key: "findings", label: "Findings", href: "/findings" },
  { key: "viewer", label: "Viewer", href: "/viewer" },
  { key: "matrix", label: "Matrix", href: "/matrix" },
  { key: "snapshots", label: "Snapshots", href: "/snapshots" },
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
  mimeType: string;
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
  /** Quote is the opening of the section searched (absence findings). */
  excerpt?: boolean;
};

export type DossierFindingState = "open" | "confirmed" | "rejected" | "accepted_risk";

/** A requirement a finding rests on, in one framework's catalogue. `ref` is the stored form ("G-20.2(a)", "us:809.10(b)"). */
export type DossierRequirementRefDto = { ref: string; id: string; framework: Framework; requirement: string; sourceRef: string; link: string };

/** "T-1.1(a), G-20.2(a)" for an IVDR-only list; "IVDR: T-1.1(a) · FDA: 809.10(b)" once several frameworks appear. */
export function formatRequirementRefs(refs: readonly Pick<DossierRequirementRefDto, "id" | "framework">[]): string {
  const groups = new Map<Framework, string[]>();
  for (const r of refs) groups.set(r.framework, [...(groups.get(r.framework) ?? []), r.id]);
  if (groups.size <= 1 && (groups.has("ivdr") || groups.size === 0)) return refs.map((r) => r.id).join(", ");
  return [...groups.entries()].map(([framework, ids]) => `${FRAMEWORK_LABEL[framework]}: ${ids.join(", ")}`).join(" · ");
}

/** The bucket a finding falls into (engine `FindingKind`), as the reviewer sees it. */
export const FINDING_KIND_LABEL: Record<string, { label: string; hint: string }> = {
  inconsistent: { label: "Inconsistency", hint: "Documents, or a document and the scope, disagree on a value." },
  missing: { label: "Missing", hint: "Something the dossier needs is not there." },
  incomplete: { label: "Incomplete", hint: "The document is there, but part of it is empty or missing." },
  unsupported_claim: { label: "Unsupported claim", hint: "A claim with no evidence behind it." },
  outdated_reference: { label: "Outdated reference", hint: "A revision that is not the current one." },
  na_without_reason: { label: "N/A without reason", hint: "Marked not applicable with no justification." },
};

export function findingKindLabel(kind: string): string {
  return FINDING_KIND_LABEL[kind]?.label ?? kind.replace(/_/g, " ");
}

export type DossierFindingDto = {
  subjectKey: string;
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
  catalogueRefs: DossierRequirementRefDto[];
  /** Markets the finding applies to (findings from before plan 2 read as EU). */
  markets: Market[];
  state: DossierFindingState;
  reviewerName: string | null;
  reviewNote: string | null;
  reviewedAt: string | null;
  /** Against the snapshot before: raised for the first time, came back after being verified, or carried over. Null on the first snapshot. */
  change: "new" | "reopened" | "still_open" | null;
  /** Document versions whose working copies hold this finding's applied fixes (a choice may change several). */
  fixVersionIds: string[];
  /** The side the reviewer took before drafting a fix (null: the check's own assumption stands). */
  resolution: { choice: string; label: string; action: "edit" | "record"; byName: string; at: string } | null;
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
  versionIds: string[];
  /** Scope frozen with the snapshot. */
  scope: unknown;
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
  /** "Reviewed" attestations on the shown snapshot, newest first. */
  attestations: DossierAttestationDto[];
  /** Whether review states still match the newest attestation (null when none). */
  attestationCurrent: boolean | null;
  /** Checks run only on a confirmed scope. */
  scopeConfirmed: boolean;
  /** Latest complete snapshot: the only one whose findings can be reviewed. */
  latestSnapshotId: string | null;
  snapshot: DossierSnapshotDto | null;
  snapshots: DossierSnapshotDto[];
  checks: DossierCheckSummaryDto[];
  findings: DossierFindingDto[];
  /** Files still waiting in the confirmation queue when the snapshot was taken (now). */
  unconfirmedFiles: number;
  /** Latest snapshot only: documents added, revised or removed since it was frozen (the findings predate them). */
  changedSinceSnapshot: DocumentChange[];
  /** The shown snapshot against the one before it; null for the first. */
  comparison: DossierComparisonDto | null;
};

/** What a run changed: findings closed since the previous snapshot, and the documents that changed. */
export type DossierComparisonDto = {
  previous: { id: string; seq: number; label: string };
  closed: { fingerprint: string; checkId: string; severity: string; title: string; closedBy: string | null }[];
  documents: DocumentChange[];
};

/** "S2" or "S2 · NB submission". Older unlabelled snapshots stored "S2" as their label. */
export function snapshotName(snapshot: { seq: number; label: string }): string {
  const label = snapshot.label.trim();
  return label && label !== `S${snapshot.seq}` ? `S${snapshot.seq} · ${label}` : `S${snapshot.seq}`;
}

export type DossierAttestationDto = {
  id: string;
  snapshotId: string;
  signerName: string;
  meaning: string;
  statement: string;
  contentHash: string;
  findingCounts: Record<string, number>;
  signedAt: string;
};

/** A fix applied to a document's working copy (Viewer). */
export type StagedFixDto = {
  id: string;
  findingId: string;
  fingerprint: string;
  checkId: string;
  title: string;
  versionId: string;
  method: "rule" | "llm";
  createdByName: string;
  createdAt: string;
  edits: number;
  /** applied: in the working copy; broken: its text is gone (an earlier fix was removed); outdated: drafted on an older revision. */
  status: "applied" | "broken" | "outdated";
  problem: string | null;
};
