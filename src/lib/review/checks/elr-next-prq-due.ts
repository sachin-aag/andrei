import { flattenForAnchor } from "@/lib/suggestions/locator";
import { getRichFieldValue } from "@/lib/suggestions/rich-field-value";
import { parseQualificationMatrix } from "@/lib/document-types/elr/matrix-parser";
import type { QualificationRow } from "@/lib/document-types/elr/matrix-parser";
import { recommendationMentionsDate } from "@/lib/document-types/elr/recommendation-schedule";
import { locateFieldsForMatch } from "../locate";
import type { ReviewCheckResult, ReviewFindingDraft, ReviewRunContext } from "../types";
import {
  elrYmdKey,
  extractPageDates,
  isBlankOrPlaceholderCell,
} from "./elr-dates";

const SECTION = "elr_qualification";

function metaString(
  metadata: unknown,
  key: string
): string {
  if (!metadata || typeof metadata !== "object") return "";
  const value = (metadata as Record<string, unknown>)[key];
  return typeof value === "string" ? value.trim() : "";
}

export function isPeriodicRequalificationRow(row: QualificationRow): boolean {
  const stage = row.stage.trim();
  if (/\bperformance\s+re-?qual|\brqp\b|\brqr\b/i.test(stage)) return false;
  if (/\bprq\b|periodic\s+re-?qual/i.test(stage)) return true;
  return /^(PRQR|PRQP)-/i.test(row.documentNo.trim());
}

export function pickPrqRow(
  rows: readonly QualificationRow[],
  lastPrqNo: string
): QualificationRow | null {
  const prq = rows.filter(isPeriodicRequalificationRow);
  if (prq.length === 0) return null;
  if (lastPrqNo) {
    const needle = lastPrqNo.toUpperCase();
    const match = prq.find((row) =>
      row.documentNo.toUpperCase().includes(needle)
    );
    if (match) return match;
  }
  return prq.reduce((best, row) => {
    const a = elrYmdKey(row.dateCompleted) ?? "";
    const b = elrYmdKey(best.dateCompleted) ?? "";
    return a > b ? row : best;
  });
}

function tableFieldText(content: unknown): string {
  if (!content || typeof content !== "object") return "";
  return flattenForAnchor(
    getRichFieldValue(content as Record<string, unknown>, "table")
  ).text;
}

function narrativeFieldText(content: unknown): string {
  if (!content || typeof content !== "object") return "";
  return flattenForAnchor(
    getRichFieldValue(content as Record<string, unknown>, "narrative")
  ).text;
}

function locateIn(text: string, token: string): {
  anchorText: string;
  metadata: { focusText: string; focusOccurrence?: number };
} {
  const start = text.indexOf(token);
  if (start < 0) {
    return { anchorText: token, metadata: { focusText: token } };
  }
  return locateFieldsForMatch(text, start, token);
}

function nextDueDatesInNarrative(text: string): Array<{
  text: string;
  ymd: string;
  start: number;
}> {
  return extractPageDates(text).filter((hit) => {
    const window = text.slice(Math.max(0, hit.start - 80), hit.start + hit.text.length + 40);
    return /\bnext\b|\bdue\b|\bprq\b/i.test(window);
  });
}

export function elrReviewIdentityExtra(metadata: unknown): Record<string, string> {
  return {
    nextPrqDate: metaString(metadata, "nextPrqDate"),
    lastPrqDate: metaString(metadata, "lastPrqDate"),
    lastPrqNo: metaString(metadata, "lastPrqNo"),
    periodTo: metaString(metadata, "periodTo"),
  };
}

/**
 * Title-page next PRQ due, the qualification table's PRQ Next Due Date, and
 * the qualification assessment must name the same calendar day.
 *
 * Also flags when the title-page next PRQ due is blank but Table 3 or the
 * qualification assessment names a next due date.
 */
export function elrNextPrqDueFindings(
  ctx: Pick<ReviewRunContext, "sections" | "report">
): ReviewFindingDraft[] {
  const content = ctx.sections[SECTION];
  const parsed = parseQualificationMatrix(content);
  const titleRaw = metaString(ctx.report.metadata, "nextPrqDate");
  const titleYmd = elrYmdKey(titleRaw);

  if (!parsed.ok) return [];

  const findings: ReviewFindingDraft[] = [];
  const lastPrqNo = metaString(ctx.report.metadata, "lastPrqNo");
  const prq = pickPrqRow(parsed.rows, lastPrqNo);
  const tableText = tableFieldText(content);
  const narrative = narrativeFieldText(content);

  const tableYmd = prq && !isBlankOrPlaceholderCell(prq.nextDueDate)
    ? elrYmdKey(prq.nextDueDate)
    : null;

  const narrativeNextDues = narrative.trim() ? nextDueDatesInNarrative(narrative) : [];

  if (!titleYmd) {
    if (tableYmd && prq) {
      const located = locateIn(tableText, prq.nextDueDate);
      findings.push({
        section: SECTION,
        contentPath: "table",
        anchorText: located.anchorText,
        message: `Title-page next PRQ due is blank, but the PRQ row Next Due Date is ${prq.nextDueDate}. Fill in the title-page date to match.`,
        severity: "critical",
        kind: "needs_human",
        metadata: { ...located.metadata, check: "next_prq_due_blank_title" },
      });
    }

    if (narrativeNextDues.length > 0) {
      const firstHit = narrativeNextDues[0]!;
      const located = locateFieldsForMatch(narrative, firstHit.start, firstHit.text);
      findings.push({
        section: SECTION,
        contentPath: "narrative",
        anchorText: located.anchorText,
        message: `Title-page next PRQ due is blank, but the qualification assessment names ${firstHit.text} as next due. Fill in the title-page date.`,
        severity: "critical",
        kind: "needs_human",
        metadata: { ...located.metadata, check: "next_prq_due_blank_title" },
      });
    }

    return findings;
  }

  if (tableYmd && tableYmd !== titleYmd && prq) {
    const located = locateIn(tableText, prq.nextDueDate);
    findings.push({
      section: SECTION,
      contentPath: "table",
      anchorText: located.anchorText,
      message: `Next PRQ due on the title page is ${titleRaw}, but the PRQ row Next Due Date is ${prq.nextDueDate}. They must be the same calendar day.`,
      severity: "major",
      kind: "needs_human",
      metadata: { ...located.metadata, check: "next_prq_due" },
    });
  }

  if (narrative.trim()) {
    const mismatch = narrativeNextDues.find((hit) => hit.ymd !== titleYmd);
    if (mismatch) {
      const located = locateFieldsForMatch(narrative, mismatch.start, mismatch.text);
      findings.push({
        section: SECTION,
        contentPath: "narrative",
        anchorText: located.anchorText,
        message: `The qualification assessment names ${mismatch.text} as next due, but the title-page next PRQ due is ${titleRaw}.`,
        severity: "major",
        kind: "needs_human",
        metadata: { ...located.metadata, check: "next_prq_due" },
      });
    } else if (
      narrativeNextDues.length === 0 &&
      /\bnext\b.*\bprq\b|\bprq\b.*\bdue\b/i.test(narrative) &&
      !recommendationMentionsDate(narrative, titleRaw)
    ) {
      findings.push({
        section: SECTION,
        contentPath: "narrative",
        anchorText: "",
        message: `The qualification assessment discusses next PRQ due but does not name the title-page date ${titleRaw}.`,
        severity: "major",
        kind: "needs_human",
        metadata: { check: "next_prq_due" },
      });
    }
  }

  return findings;
}

export async function runElrNextPrqDueCheck(
  ctx: ReviewRunContext
): Promise<ReviewCheckResult> {
  return { findings: elrNextPrqDueFindings(ctx) };
}
