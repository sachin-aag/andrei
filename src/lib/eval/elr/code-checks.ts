/**
 * Deterministic ELR eval checks. Format and blank completeness come from the
 * F10-shaped column schemas (`matrix-columns.ts` / `elrTableHeadersForSection`).
 * F22 is the proposed title-page format number (SOP/DP/QA/014/F22-R00), not a
 * second table layout — do not invent F22 column rules here.
 *
 * Exact date matches run only when `expectedOutput.dates` holds a verified
 * answer. SOP next-due arithmetic that MJ has not confirmed stays provisional.
 */

import { parseAiFixCommentContent } from "@/lib/ai/suggestion-gating";
import { parseElrIdentityDate } from "@/lib/document-types/elr/financial-year";
import {
  missingColumnLabels,
  normalizeHeader,
  resolveColumns,
  type MatrixColumnSchema,
} from "@/lib/document-types/design-verification/matrix-columns";
import {
  BREAKDOWN_COLUMN_SCHEMA,
  CALIBRATION_COLUMN_SCHEMA,
  CLEANING_VALIDATION_COLUMN_SCHEMA,
  CSV_STATUS_COLUMN_SCHEMA,
  ELR_REVISION_HISTORY_COLUMN_SCHEMA,
  MEDIA_FILL_COLUMN_SCHEMA,
  PREVENTIVE_MAINTENANCE_COLUMN_SCHEMA,
  PROCESS_VALIDATION_COLUMN_SCHEMA,
  QMS_COLUMN_SCHEMA,
  QRA_REVIEW_COLUMN_SCHEMA,
  QUALIFICATION_COLUMN_SCHEMA,
} from "@/lib/document-types/elr/matrix-columns";
import { elrTableHeadersForSection } from "@/lib/document-types/elr/sections";
import type { TableOperation } from "@/lib/suggestions/table-operation";
import type {
  ElrCriterionScore,
  ElrExpectedOutput,
  ElrExtractedDraft,
  ElrVerifiedDate,
} from "./types";

const PLACEHOLDER_RE = /<[^>\n]{1,80}>/;

export const ELR_DATE_COLUMN_IDS: Record<string, readonly string[]> = {
  elr_qualification: ["dateCompleted", "nextDueDate"],
  elr_process_validation: ["dateCompleted", "nextDueDate"],
  elr_cleaning_validation: ["dateCompleted", "nextDueDate"],
  elr_qra_review: ["dateApproved", "reviewDueDate"],
  elr_media_fill: ["date"],
  elr_calibration: ["dueDate", "doneDate"],
  elr_preventive_maintenance: ["dueDate", "completedDate"],
  elr_breakdowns: ["date"],
  elr_qms: ["dateInitiated", "dateClosed"],
  elr_csv_status: ["lastValidationDate", "revalidationDueDate"],
  elr_revision_history: ["effectiveDate"],
};

const SCHEMA_BY_SECTION: Record<
  string,
  readonly MatrixColumnSchema<string>[]
> = {
  elr_qualification: QUALIFICATION_COLUMN_SCHEMA,
  elr_process_validation: PROCESS_VALIDATION_COLUMN_SCHEMA,
  elr_cleaning_validation: CLEANING_VALIDATION_COLUMN_SCHEMA,
  elr_qra_review: QRA_REVIEW_COLUMN_SCHEMA,
  elr_media_fill: MEDIA_FILL_COLUMN_SCHEMA,
  elr_calibration: CALIBRATION_COLUMN_SCHEMA,
  elr_preventive_maintenance: PREVENTIVE_MAINTENANCE_COLUMN_SCHEMA,
  elr_breakdowns: BREAKDOWN_COLUMN_SCHEMA,
  elr_qms: QMS_COLUMN_SCHEMA,
  elr_csv_status: CSV_STATUS_COLUMN_SCHEMA,
  elr_revision_history: ELR_REVISION_HISTORY_COLUMN_SCHEMA,
};

export function datesEqual(
  left: string | undefined,
  right: string | undefined
): boolean {
  if (!left?.trim() || !right?.trim()) return false;
  const a = parseElrIdentityDate(left);
  const b = parseElrIdentityDate(right);
  if (a && b) {
    return a.year === b.year && a.month === b.month && a.day === b.day;
  }
  return collapse(left) === collapse(right);
}

function collapse(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

export function isBlankOrPlaceholder(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  return PLACEHOLDER_RE.test(trimmed);
}

function score(
  criterion: ElrCriterionScore["criterion"],
  verdict: ElrCriterionScore["verdict"],
  reasoning: string
): ElrCriterionScore {
  return { criterion, verdict, reasoning, source: "code" };
}

function tableOpFromDraft(draftText: string): TableOperation | undefined {
  try {
    return parseAiFixCommentContent(draftText).tableOperation;
  } catch {
    return undefined;
  }
}

export function checkFormatCompliance(input: {
  section: string;
  kind: ElrExtractedDraft["kind"];
  draftText: string;
}): ElrCriterionScore {
  if (input.kind === "narrative" || input.kind === "identity") {
    return score(
      "format_compliance",
      "not_applicable",
      "Narrative / identity drafts are not scored against the evidence-table headers."
    );
  }
  const schema = SCHEMA_BY_SECTION[input.section];
  const expectedHeaders = elrTableHeadersForSection(input.section);
  if (!schema || expectedHeaders.length === 0) {
    return score(
      "format_compliance",
      "not_applicable",
      `No ELR table schema registered for ${input.section}.`
    );
  }
  const op = tableOpFromDraft(input.draftText);
  if (op?.kind === "create_table") {
    const resolution = resolveColumns(op.headers, op.rows ?? [], schema);
    const missing = missingColumnLabels(resolution.unresolved, schema);
    if (missing.length > 0) {
      return score(
        "format_compliance",
        "fail",
        `create_table is missing schema columns: ${missing.join(", ")}.`
      );
    }
    return score(
      "format_compliance",
      "pass",
      "create_table headers resolve to the section column schema."
    );
  }
  if (op?.kind === "insert_column") {
    const header = normalizeHeader(op.header);
    const matches = schema.some((col) =>
      col.aliases.some((alias) => alias === header)
    );
    if (!matches) {
      return score(
        "format_compliance",
        "fail",
        `insert_column header "${op.header}" is not in the ${input.section} schema.`
      );
    }
    return score(
      "format_compliance",
      "pass",
      "insert_column header matches the section schema."
    );
  }
  if (op?.kind === "edit_cells" || op?.kind === "insert_rows") {
    return score(
      "format_compliance",
      "pass",
      `${op.kind} does not change the table schema; headers stay the F10-shaped template.`
    );
  }
  return score(
    "format_compliance",
    "unknown",
    "No tableOperation on the draft; format cannot be checked in code."
  );
}

function cellsFromOp(op: TableOperation | undefined): string[] {
  if (!op) return [];
  switch (op.kind) {
    case "edit_cells":
      return op.cells.map((cell) => cell.insertText);
    case "insert_rows":
      return op.rows.flat();
    case "create_table":
      return (op.rows ?? []).flat();
    case "insert_column":
      return op.values ?? [];
    case "delete_rows":
    case "delete_table":
    case "delete_column":
      return [];
    default: {
      const _never: never = op;
      return _never;
    }
  }
}

export function checkCompletenessBlanks(input: {
  section: string;
  kind: ElrExtractedDraft["kind"];
  draftText: string;
  targetField: string;
}): ElrCriterionScore {
  if (input.kind === "identity") {
    try {
      const payload = parseAiFixCommentContent(input.draftText);
      const blanks = (payload.identityOperation?.fields ?? []).filter((field) =>
        isBlankOrPlaceholder(field.value)
      );
      if (blanks.length > 0) {
        return score(
          "completeness",
          "fail",
          `Identity fields left blank or placeholder: ${blanks.map((f) => f.key).join(", ")}.`
        );
      }
    } catch {
      // fall through
    }
  }

  const payload = (() => {
    try {
      return parseAiFixCommentContent(input.draftText);
    } catch {
      return null;
    }
  })();
  const op = payload?.tableOperation;
  const cells = cellsFromOp(op ?? undefined);
  const text = payload?.insertText || input.draftText;
  const blanks = [
    ...cells.filter(isBlankOrPlaceholder),
    ...(isBlankOrPlaceholder(text) && cells.length === 0 ? [text] : []),
  ];
  if (cells.length === 0 && !text.trim()) {
    return score(
      "completeness",
      "fail",
      "Draft is empty — required fields were not filled."
    );
  }
  if (blanks.length > 0) {
    return score(
      "completeness",
      "fail",
      "Draft contains blank or <placeholder> values. Whether that is justified by missing evidence is a judge question."
    );
  }
  return score(
    "completeness",
    "pass",
    "No blank or placeholder tokens in the drafted cells / text."
  );
}

export function checkExactDates(input: {
  draftText: string;
  expected?: ElrExpectedOutput;
}): ElrCriterionScore {
  const dates = input.expected?.dates ?? [];
  if (dates.length === 0) {
    return score(
      "date_correctness",
      "unknown",
      "No verified expected dates — leave label meaning to the judge."
    );
  }
  const failures: string[] = [];
  const passes: string[] = [];
  for (const spec of dates) {
    const hit = findDateInDraft(input.draftText, spec);
    if (spec.wrong?.some((value) => dateAppears(input.draftText, value))) {
      failures.push(
        `${spec.field}: draft used a confirmed-wrong value (expected ${spec.expected}).`
      );
      continue;
    }
    if (hit === "expected") {
      passes.push(`${spec.field}=${spec.expected}`);
      continue;
    }
    if (spec.provisional) {
      continue;
    }
    failures.push(
      `${spec.field}: expected ${spec.expected} was not found in the draft.`
    );
  }
  if (failures.length > 0) {
    return score("date_correctness", "fail", failures.join(" "));
  }
  if (passes.length === 0) {
    return score(
      "date_correctness",
      "unknown",
      "Verified specs were only provisional; not an exact-match gold answer."
    );
  }
  return score(
    "date_correctness",
    "pass",
    `Exact match: ${passes.join("; ")}.`
  );
}

function dateAppears(draftText: string, raw: string): boolean {
  if (datesEqual(draftText, raw)) return true;
  const parsed = parseElrIdentityDate(raw);
  if (!parsed) {
    return collapse(draftText).includes(collapse(raw));
  }
  const variants = dateVariants(parsed);
  return variants.some((variant) => collapse(draftText).includes(collapse(variant)));
}

function dateVariants(d: { year: number; month: number; day: number }): string[] {
  const dd = String(d.day).padStart(2, "0");
  const mm = String(d.month).padStart(2, "0");
  const yyyy = String(d.year);
  const yy = yyyy.slice(2);
  return [
    `${dd}/${mm}/${yy}`,
    `${dd}/${mm}/${yyyy}`,
    `${dd}-${mm}-${yy}`,
    `${dd}-${mm}-${yyyy}`,
  ];
}

function findDateInDraft(
  draftText: string,
  spec: ElrVerifiedDate
): "expected" | "missing" {
  if (spec.documentNo && !collapse(draftText).includes(collapse(spec.documentNo))) {
    // Document number may live in another cell; still allow the date match.
  }
  return dateAppears(draftText, spec.expected) ? "expected" : "missing";
}

export function runElrCodeChecks(input: {
  draft: ElrExtractedDraft;
  draftText: string;
  expected?: ElrExpectedOutput;
}): ElrCriterionScore[] {
  return [
    checkExactDates({ draftText: input.draftText, expected: input.expected }),
    checkCompletenessBlanks({
      section: input.draft.section,
      kind: input.draft.kind,
      draftText: input.draftText,
      targetField: input.draft.targetField,
    }),
    checkFormatCompliance({
      section: input.draft.section,
      kind: input.draft.kind,
      draftText: input.draftText,
    }),
  ];
}
