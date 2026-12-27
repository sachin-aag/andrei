/**
 * ELR dataset + judge types. Item unit is one draft (suggestion), not a
 * whole chat turn — a turn with several drafts cannot get one clean verdict.
 */

/**
 * Single capture target. Date vs prose (and later tenant / month / decision)
 * are metadata slices, not separate ingest pipelines.
 */
export const ELR_MASTER_DATASET = "elr-eval-master";

export const ELR_DATE_SELECTION_DATASET = "elr-date-selection";
export const ELR_PROSE_CLAIMS_DATASET = "elr-prose-claims";

export const ELR_SLICE_NAMES = [
  ELR_DATE_SELECTION_DATASET,
  ELR_PROSE_CLAIMS_DATASET,
] as const;

export type ElrSliceName = (typeof ELR_SLICE_NAMES)[number];

export const ELR_DATASET_NAMES = [
  ELR_MASTER_DATASET,
  ...ELR_SLICE_NAMES,
] as const;

export type ElrDatasetName = (typeof ELR_DATASET_NAMES)[number];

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
  modelOutput: string;
  /** Pack id (`mj` / `demo` / …) from ANDREI_CUSTOMER. */
  tenant: string;
  /** ISO-8601 capture time (date, time, month all derivable). */
  capturedAt: string;
  documentType: string;
  section: string;
  targetField: string;
  draftKind: ElrDraftKind;
  /** Date vs prose slice — same as the Langfuse dataset this item lives in. */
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
