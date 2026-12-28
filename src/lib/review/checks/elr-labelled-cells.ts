import {
  trailingCitationListStart,
  sourceCitationsByNumber,
} from "@/lib/suggestions/citations-at-end";
import {
  citationNumbersFromMarker,
  parseSourceCitation,
} from "@/lib/placeholders/citation-bracket";
import { flattenForAnchor } from "@/lib/suggestions/locator";
import { getRichFieldValue } from "@/lib/suggestions/rich-field-value";
import { readDocumentPage } from "@/lib/attachments/retrieval";
import {
  parseCalibrationMatrix,
  parseCleaningValidationMatrix,
  parsePreventiveMaintenanceMatrix,
  parseProcessValidationMatrix,
  parseQualificationMatrix,
  parseQraReviewMatrix,
} from "@/lib/document-types/elr/matrix-parser";
import { locateFieldsForMatch } from "../locate";
import type { ReviewCheckResult, ReviewFindingDraft, ReviewRunContext } from "../types";
import {
  elrYmdKey,
  extractPageDates,
  isBlankOrPlaceholderCell,
  pageContainsYmd,
} from "./elr-dates";

const STAMP_LABEL =
  /issued\s+by\s+qa|copy[-\s]?issue|printer|print(?:ed|out)|vacuum|form\s+rev|revision\s+date|\brev(?:ision)?\s*(?:no\.?|date)/i;

const COMPLETION_LABEL =
  /effective\s+date|approval\s+date|date\s+completed|completion\s+date|date\s+of\s+approval|approved\s+on|date\s+approved/i;

type CellKind = "completedDate" | "nextDue";

type LabelledSection = {
  section: string;
  parse: (content: unknown) =>
    | { ok: false }
    | { ok: true; rows: Array<Record<string, string>> };
  columns: ReadonlyArray<{ id: string; kind: CellKind; label: string }>;
};

const LABELLED_SECTIONS: readonly LabelledSection[] = [
  {
    section: "elr_qualification",
    parse: parseQualificationMatrix,
    columns: [
      { id: "dateCompleted", kind: "completedDate", label: "Date Completed" },
      { id: "nextDueDate", kind: "nextDue", label: "Next Due Date" },
    ],
  },
  {
    section: "elr_process_validation",
    parse: parseProcessValidationMatrix,
    columns: [
      { id: "dateCompleted", kind: "completedDate", label: "Date Completed" },
      { id: "nextDueDate", kind: "nextDue", label: "Next Due / Review Date" },
    ],
  },
  {
    section: "elr_cleaning_validation",
    parse: parseCleaningValidationMatrix,
    columns: [
      { id: "dateCompleted", kind: "completedDate", label: "Date Completed" },
      { id: "nextDueDate", kind: "nextDue", label: "Next Due / Review Date" },
    ],
  },
  {
    section: "elr_qra_review",
    parse: parseQraReviewMatrix,
    columns: [
      { id: "dateApproved", kind: "completedDate", label: "Date Approved" },
      { id: "reviewDueDate", kind: "nextDue", label: "Review / Reassessment Due" },
    ],
  },
  {
    section: "elr_calibration",
    parse: parseCalibrationMatrix,
    columns: [
      { id: "doneDate", kind: "completedDate", label: "Cal. Done Date" },
      { id: "dueDate", kind: "nextDue", label: "Cal. Due Date" },
    ],
  },
  {
    section: "elr_preventive_maintenance",
    parse: parsePreventiveMaintenanceMatrix,
    columns: [
      { id: "completedDate", kind: "completedDate", label: "PM Completed Date" },
      { id: "dueDate", kind: "nextDue", label: "PM Due Date" },
    ],
  },
];

type PageQuote = { filename: string; page: number; text: string };

function tableAndBibliography(content: unknown): {
  tableText: string;
  bibliography: string;
  narrativeText: string;
} {
  if (!content || typeof content !== "object") {
    return { tableText: "", bibliography: "", narrativeText: "" };
  }
  const record = content as Record<string, unknown>;
  const tableText = flattenForAnchor(getRichFieldValue(record, "table")).text;
  const narrativeText = flattenForAnchor(getRichFieldValue(record, "narrative")).text;
  const combined = `${tableText}\n\n${narrativeText}`;
  const start = trailingCitationListStart(combined);
  const bibliography = start >= 0 ? combined.slice(start) : "";
  return { tableText, bibliography, narrativeText };
}

function locateIn(
  text: string,
  token: string
): { anchorText: string; metadata: { focusText: string; focusOccurrence?: number } } {
  const start = text.indexOf(token);
  if (start < 0) return { anchorText: token, metadata: { focusText: token } };
  return locateFieldsForMatch(text, start, token);
}

/**
 * Extract the citation source for a specific cell's value.
 * Returns null if the cell has no inline citation marker like [5].
 * This ensures each cell is checked against its own citation, not the row's first.
 */
function citedSourceForCell(
  cellValue: string,
  tableAndNarrativeText: string,
  knownFilenames: readonly string[]
): { filename: string; page: number } | null {
  // Find numeric citation markers like [5] or [1,2] in the cell value
  const markerMatch = cellValue.match(/\[[\d,\s]+\]/);
  if (!markerMatch) return null;

  const citationNumbers = citationNumbersFromMarker(markerMatch[0]);
  if (citationNumbers.length === 0) return null;

  // Look up the source for the first citation number in the bibliography
  const parkedByNumber = sourceCitationsByNumber(tableAndNarrativeText);
  const firstNumber = citationNumbers[0]!;
  const parkedSource = parkedByNumber.get(firstNumber);
  if (!parkedSource) return null;

  const parsed = parseSourceCitation(parkedSource, knownFilenames);
  if (!parsed || parsed.pages.length === 0) return null;

  return { filename: parsed.filename, page: parsed.pages[0]! };
}

function labelKindAt(page: string, start: number): "completion" | "stamp" | "other" {
  const window = page.slice(Math.max(0, start - 80), start + 24);
  if (COMPLETION_LABEL.test(window)) return "completion";
  if (STAMP_LABEL.test(window)) return "stamp";
  return "other";
}

function attachmentIdFor(
  ctx: Pick<ReviewRunContext, "attachmentByFilename">,
  filename: string
): string | undefined {
  return (
    ctx.attachmentByFilename.get(filename) ??
    [...ctx.attachmentByFilename.entries()].find(
      ([name]) => name.toLowerCase() === filename.toLowerCase()
    )?.[1]
  );
}

/**
 * Extract inline-cited dates from narrative text. Looks for patterns like
 * "23/07/2026 [1]" or "29-Jun-2026 [2]" where the citation marker immediately
 * follows a date. Returns the date string, its parsed YMD key, and the citation number.
 */
function narrativeCitedDates(
  narrativeText: string
): Array<{ dateText: string; ymd: string; citationNumber: number; start: number }> {
  // Match a date followed by a citation marker like [1] or [1,2]
  const dateWithCiteRe =
    /\b(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}|\d{1,2}[\/\-](?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[\/\-]\d{2,4}|\d{1,2}\s*(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)(?:uary|ruary|ch|il|e|y|ust|tember|ober|ember)?\s*\d{2,4})\s*\[(\d+)(?:,\d+)*\]/gi;
  const results: Array<{ dateText: string; ymd: string; citationNumber: number; start: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = dateWithCiteRe.exec(narrativeText)) !== null) {
    const dateText = match[1]!;
    const ymd = elrYmdKey(dateText);
    if (!ymd) continue;
    const citationNumber = parseInt(match[2]!, 10);
    if (!Number.isFinite(citationNumber)) continue;
    results.push({ dateText, ymd, citationNumber, start: match.index });
  }
  return results;
}

/**
 * Map citation numbers in the narrative to their source file/page from the bibliography.
 * Citation lines may appear as "1. [filename.pdf, p. N]" (numbered) or just "[filename.pdf, p. N]"
 * (unnumbered, e.g., from TipTap orderedList which strips the number prefix when flattened).
 * Unnumbered lines are assigned numbers sequentially based on order of appearance.
 */
function narrativeCitationSources(
  bibliography: string,
  knownFilenames: readonly string[]
): Map<number, { filename: string; page: number }> {
  const sources = new Map<number, { filename: string; page: number }>();
  
  // Split into lines and process each citation-only line
  const lines = bibliography.split("\n");
  let citationNumber = 0;
  
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    // Skip the "Citations:" heading line
    if (/^(citations|references)\s*:?\s*$/i.test(trimmed)) continue;
    
    // Try to extract an explicit number prefix like "1." or "1)" or "[1]"
    const numberMatch = trimmed.match(/^(?:\[?(\d+)\]?[.)\s]?\s*)/);
    let explicitNumber: number | undefined;
    let citationPart = trimmed;
    if (numberMatch && numberMatch[1]) {
      explicitNumber = parseInt(numberMatch[1], 10);
      citationPart = trimmed.slice(numberMatch[0].length);
    }
    
    // Check if this line contains a source citation like [filename, p. N]
    const bracketMatch = citationPart.match(/\[([^\]]+,\s*p\.?\s*\d+)\]/i);
    if (!bracketMatch) continue;
    
    // Use explicit number if present, otherwise auto-increment
    if (explicitNumber !== undefined) {
      citationNumber = explicitNumber;
    } else {
      citationNumber++;
    }
    
    const bracket = `[${bracketMatch[1]}]`;
    const parsed = parseSourceCitation(bracket, knownFilenames);
    if (parsed && parsed.pages.length > 0) {
      sources.set(citationNumber, { filename: parsed.filename, page: parsed.pages[0]! });
    }
  }
  
  return sources;
}

export function elrLabelledCellFindings(args: {
  sections: ReviewRunContext["sections"];
  attachmentFilenames: string[];
  pages: readonly PageQuote[];
}): ReviewFindingDraft[] {
  const findings: ReviewFindingDraft[] = [];
  const pageByKey = new Map(
    args.pages.map((page) => [
      `${page.filename.toLowerCase()}::${page.page}`,
      page.text,
    ])
  );

  for (const spec of LABELLED_SECTIONS) {
    const content = args.sections[spec.section];
    const parsed = spec.parse(content);
    if (!parsed.ok || parsed.rows.length === 0) continue;
    const { tableText, bibliography, narrativeText } = tableAndBibliography(content);
    // Combined text for citation lookup (table + narrative has the Citations list)
    const combinedText = `${tableText}\n\n${narrativeText}`;

    for (const row of parsed.rows) {
      for (const col of spec.columns) {
        const raw = (row[col.id] ?? "").trim();
        if (isBlankOrPlaceholderCell(raw)) continue;
        const ymd = elrYmdKey(raw);
        if (!ymd) continue;

        // Get the citation source for THIS SPECIFIC CELL, not the row's first citation.
        // If the cell has no citation marker (e.g., "29/06/2025" without [n]),
        // skip citation-based verification — uncited cells are either derived values
        // or need separate handling.
        const cellSource = citedSourceForCell(raw, combinedText, args.attachmentFilenames);
        if (!cellSource) continue; // No inline citation marker — skip verification

        const pageText = pageByKey.get(
          `${cellSource.filename.toLowerCase()}::${cellSource.page}`
        );
        if (!pageText) continue;
        const pageDates = extractPageDates(pageText);

        const located = locateIn(tableText, raw);

        if (col.kind === "nextDue" && !pageContainsYmd(pageText, ymd)) {
          findings.push({
            section: spec.section,
            contentPath: "table",
            anchorText: located.anchorText,
            message: `${col.label} ${raw} is not printed on ${cellSource.filename}, p. ${cellSource.page}. Next due is SOP/DP/QA/014 §7.17.17 arithmetic — do not cite a page that does not print it.`,
            severity: "major",
            kind: "needs_human",
            metadata: { ...located.metadata, check: "derived_value" },
          });
          continue;
        }

        if (col.kind === "completedDate" && !pageContainsYmd(pageText, ymd)) {
          findings.push({
            section: spec.section,
            contentPath: "table",
            anchorText: located.anchorText,
            message: `${col.label} ${raw} is not on ${cellSource.filename}, p. ${cellSource.page}. Leave the cell blank rather than inventing a date.`,
            severity: "major",
            kind: "needs_human",
            metadata: { ...located.metadata, check: "invented_value" },
          });
          continue;
        }

        if (col.kind !== "completedDate" || pageDates.length < 2) continue;

        const savedHits = pageDates.filter((hit) => hit.ymd === ymd);
        const completionHit = pageDates.find(
          (hit) => labelKindAt(pageText, hit.start) === "completion"
        );
        const savedIsStamp = savedHits.some(
          (hit) => labelKindAt(pageText, hit.start) === "stamp"
        );

        if (
          savedIsStamp ||
          (completionHit && completionHit.ymd !== ymd)
        ) {
          const expected = completionHit?.text ?? "the date next to Effective Date / Approval Date";
          findings.push({
            section: spec.section,
            contentPath: "table",
            anchorText: located.anchorText,
            message: `${col.label} ${raw} is not the labelled completion date on ${cellSource.filename}, p. ${cellSource.page} (that page has more than one date). Use ${expected}. Copy-issue stamps, printer dates, and vacuum printouts are never this cell.`,
            severity: "major",
            kind: "needs_human",
            metadata: { ...located.metadata, check: "labelled_cell" },
          });
        }
      }
    }

    // Check narrative for derived dates cited to wrong pages
    if (narrativeText) {
      const citedDates = narrativeCitedDates(narrativeText);
      const citeSources = narrativeCitationSources(bibliography, args.attachmentFilenames);
      for (const { dateText, ymd, citationNumber } of citedDates) {
        const source = citeSources.get(citationNumber);
        if (!source) continue;
        const pageText = pageByKey.get(
          `${source.filename.toLowerCase()}::${source.page}`
        );
        if (!pageText) continue;
        if (pageContainsYmd(pageText, ymd)) continue;
        const located = locateIn(narrativeText, dateText);
        findings.push({
          section: spec.section,
          contentPath: "narrative",
          anchorText: located.anchorText,
          message: `Narrative date ${dateText} is not printed on ${source.filename}, p. ${source.page}. If this is a derived next-due (SOP/DP/QA/014 §7.17.17 arithmetic), do not cite a page that does not print it.`,
          severity: "major",
          kind: "needs_human",
          metadata: { ...located.metadata, check: "narrative_derived_value" },
        });
      }
    }
  }

  return findings;
}

async function loadCitedPages(
  ctx: ReviewRunContext
): Promise<PageQuote[]> {
  const needed = new Map<string, { filename: string; page: number; attachmentId: string }>();

  for (const spec of LABELLED_SECTIONS) {
    const content = ctx.sections[spec.section];
    const parsed = spec.parse(content);
    if (!parsed.ok) continue;
    const { tableText, narrativeText } = tableAndBibliography(content);
    const combinedText = `${tableText}\n\n${narrativeText}`;

    // Collect all unique cited pages from all cells in all rows
    for (const row of parsed.rows) {
      for (const col of spec.columns) {
        const cellValue = (row[col.id] ?? "").trim();
        if (!cellValue) continue;

        const source = citedSourceForCell(cellValue, combinedText, ctx.attachmentFilenames);
        if (!source) continue;
        const attachmentId = attachmentIdFor(ctx, source.filename);
        if (!attachmentId) continue;
        const key = `${source.filename.toLowerCase()}::${source.page}`;
        if (!needed.has(key)) {
          needed.set(key, {
            filename: source.filename,
            page: source.page,
            attachmentId,
          });
        }
      }
    }
  }

  const pages: PageQuote[] = [];
  await Promise.all(
    [...needed.values()].map(async (job) => {
      const read = await readDocumentPage({
        reportId: ctx.report.id,
        attachmentId: job.attachmentId,
        pageNumber: job.page,
      });
      const text = [read?.transcript, read?.visualInterpretation]
        .filter(Boolean)
        .join("\n");
      pages.push({ filename: job.filename, page: job.page, text });
    })
  );
  return pages;
}

export async function runElrLabelledCellsCheck(
  ctx: ReviewRunContext
): Promise<ReviewCheckResult> {
  const pages = await loadCitedPages(ctx);
  return {
    findings: elrLabelledCellFindings({
      sections: ctx.sections,
      attachmentFilenames: ctx.attachmentFilenames,
      pages,
    }),
  };
}
