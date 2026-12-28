/**
 * ELR dataset + judge types. Item unit is one draft (suggestion), not a
 * whole chat turn — a turn with several drafts cannot get one clean verdict.
 */

/**
 * Date vs prose are separate Langfuse datasets, and each dataset is
 * tenant-scoped (`elr-date-selection-mj`) so packs never share an eval set.
 * Gold lives on the MJ datasets (`ELR_GOLD_TENANT`).
 */
export const ELR_DATE_SELECTION_DATASET = "elr-date-selection";
export const ELR_PROSE_CLAIMS_DATASET = "elr-prose-claims";

export const ELR_SLICE_NAMES = [
  ELR_DATE_SELECTION_DATASET,
  ELR_PROSE_CLAIMS_DATASET,
] as const;

export type ElrSliceName = (typeof ELR_SLICE_NAMES)[number];

/** Packs that may own an ELR eval dataset. Anything else becomes `unknown`. */
export const ELR_TENANT_SLUGS = [
  "mj",
  "demo",
  "convergent",
  "3xper",
  "ami",
  "lancesoft",
] as const;

export type ElrTenantSlug = (typeof ELR_TENANT_SLUGS)[number];

/** Public gold cases are MJ SOP/DP/QA/014 facts. Sync them only into MJ datasets. */
export const ELR_GOLD_TENANT: ElrTenantSlug = "mj";

export function elrTenantSlug(tenant: string | undefined): string {
  const slug = tenant?.trim().toLowerCase() ?? "";
  if ((ELR_TENANT_SLUGS as readonly string[]).includes(slug)) return slug;
  return "unknown";
}

export function elrDatasetNameForTenant(
  slice: ElrSliceName,
  tenant: string | undefined
): string {
  return `${slice}-${elrTenantSlug(tenant)}`;
}

export function elrGoldDatasetName(slice: ElrSliceName): string {
  return elrDatasetNameForTenant(slice, ELR_GOLD_TENANT);
}

export function elrSliceDatasetNamesForTenant(
  tenant: string | undefined
): string[] {
  return ELR_SLICE_NAMES.map((slice) =>
    elrDatasetNameForTenant(slice, tenant)
  );
}

/** Gold cases and the Neon judge stay ELR-specific. Live capture is all types. */
export const ELR_DOCUMENT_TYPE = "equipment_lifecycle_report";

export const ELR_CRITERIA = [
  "date_correctness",
  "claim_fairness",
  "grounding",
  "completeness",
  "format_compliance",
] as const;

export type ElrCriterion = (typeof ELR_CRITERIA)[number];

export const ELR_VERDICTS = [
  "pass",
  "fail",
  "unknown",
  "not_applicable",
] as const;

export type ElrVerdict = (typeof ELR_VERDICTS)[number];

export const ELR_CAPTURE_REASONS = [
  "accepted",
  "dismissed",
  "heavily_edited",
  "sampled",
  "gold",
] as const;

export type ElrCaptureReason = (typeof ELR_CAPTURE_REASONS)[number];

export const ELR_REVIEW_STATUSES = [
  "unreviewed",
  "proposed_label",
  "human_verified",
] as const;

export type ElrReviewStatus = (typeof ELR_REVIEW_STATUSES)[number];

export const ELR_SCORE_SOURCES = ["code", "judge", "gold"] as const;

export type ElrScoreSource = (typeof ELR_SCORE_SOURCES)[number];

export type ElrCitedPage = {
  filename: string;
  pageNumber: number;
  text: string;
};

export type ElrTitlePageDates = {
  periodFrom?: string;
  periodTo?: string;
  lastPrqNo?: string;
  lastPrqDate?: string;
  nextPrqDate?: string;
};

export type ElrEvalItemInput = {
  userRequest: string;
  section: string;
  targetField: string;
  citedPageEvidence: ElrCitedPage[];
  titlePageDates: ElrTitlePageDates;
};

export type ElrVerifiedDate = {
  documentNo?: string;
  stage?: string;
  field: string;
  expected: string;
  /** Confirmed wrong values — exact-match fail if the draft wrote one of these. */
  wrong?: string[];
  /** Hint only; never an exact-match gold answer. */
  provisional?: string;
};

export type ElrExpectedOutput = {
  dates?: ElrVerifiedDate[];
  labels?: Partial<Record<ElrCriterion, ElrVerdict>>;
};

export type ElrDraftKind = "table" | "narrative" | "identity";

export type ElrEvalItemMetadata = {
  /** Original AI draft. Never overwritten by a later human edit. */
  modelOutput: string;
  /**
   * PII-redacted live field after a human edit (`heavily_edited`). Not gold —
   * `expectedOutput` stays empty until a verified gold item is synced.
   */
  editedText?: string;
  /** Pack id (`mj` / `demo` / …) from ANDREI_CUSTOMER. */
  tenant: string;
  /** ISO-8601 capture time (date, time, month all derivable). */
  capturedAt: string;
  documentType: string;
  section: string;
  targetField: string;
  draftKind: ElrDraftKind;
  /** Date vs prose kind. Langfuse dataset is `${slice}-${tenant}`. */
  slice: ElrSliceName;
  /** Comment kind (`ai_fix`, `ai_redraft`, …) when known. */
  suggestionKind?: string;
  /** Accept / dismiss / heavily_edited / sampled / gold. */
  decision: ElrCaptureReason;
  actorUserId?: string;
  modelId?: string;
  promptVersion?: string;
  documentNo?: string;
  reportId: string;
  chatSessionId?: string;
  chatMessageId?: string;
  suggestionId: string;
  outcome?: ElrCaptureReason;
  captureReason: ElrCaptureReason;
  reviewStatus: ElrReviewStatus;
  traceId?: string;
  labelledBy?: string;
  labelNote?: string;
};

export type ElrExtractedDraft = {
  suggestionId: string;
  section: string;
  targetField: string;
  kind: ElrDraftKind;
  text: string;
  summary?: string;
};

export type ElrCriterionScore = {
  criterion: ElrCriterion;
  verdict: ElrVerdict;
  reasoning: string;
  source: ElrScoreSource;
};

export type ElrJudgeResult = {
  scores: ElrCriterionScore[];
  judgeRan: boolean;
  judgeError?: string;
};

export const ELR_DATE_BEARING_SECTIONS = [
  "elr_qualification",
  "elr_process_validation",
  "elr_cleaning_validation",
  "elr_qra_review",
  "elr_media_fill",
  "elr_calibration",
  "elr_preventive_maintenance",
  "elr_breakdowns",
  "elr_qms",
  "elr_csv_status",
  "elr_revision_history",
] as const;

export const ELR_TITLE_DATE_KEYS = [
  "periodFrom",
  "periodTo",
  "lastPrqDate",
  "nextPrqDate",
] as const;

export function isElrDateBearingSection(section: string): boolean {
  return (ELR_DATE_BEARING_SECTIONS as readonly string[]).includes(section);
}

export function datasetForDraft(draft: {
  section: string;
  targetField: string;
  kind: ElrDraftKind;
}): ElrSliceName {
  if (draft.kind === "identity") {
    return ELR_DATE_SELECTION_DATASET;
  }
  if (draft.kind === "table" && isElrDateBearingSection(draft.section)) {
    return ELR_DATE_SELECTION_DATASET;
  }
  if (
    draft.targetField === "table" &&
    isElrDateBearingSection(draft.section)
  ) {
    return ELR_DATE_SELECTION_DATASET;
  }
  return ELR_PROSE_CLAIMS_DATASET;
}
