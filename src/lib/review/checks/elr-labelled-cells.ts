import { citedPagesFromText } from "@/lib/ai/chat/claim-facts";
import { trailingCitationListStart } from "@/lib/suggestions/citations-at-end";
import {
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
} {
  if (!content || typeof content !== "object") {
    return { tableText: "", bibliography: "" };
  }
  const record = content as Record<string, unknown>;
  const tableText = flattenForAnchor(getRichFieldValue(record, "table")).text;
  const narrative = flattenForAnchor(getRichFieldValue(record, "narrative")).text;
  const combined = `${tableText}\n\n${narrative}`;
  const start = trailingCitationListStart(combined);
  const bibliography = start >= 0 ? combined.slice(start) : "";
  return { tableText, bibliography };
}

function locateIn(
  text: string,
  token: string
): { anchorText: string; metadata: { focusText: string; focusOccurrence?: number } } {
  const start = text.indexOf(token);
  if (start < 0) return { anchorText: token, metadata: { focusText: token } };
  return locateFieldsForMatch(text, start, token);
}

function citedSourceForRow(
  rowValues: readonly string[],
  bibliography: string,
  knownFilenames: readonly string[]
): { filename: string; page: number } | null {
  const rowText = rowValues.filter(Boolean).join(" ");
  const window = bibliography ? `${rowText}\n\n${bibliography}` : rowText;
  const cited = citedPagesFromText(window)[0];
  if (!cited) return null;
  const parsed = parseSourceCitation(
    `[${cited.filename}, p. ${cited.page}]`,
    knownFilenames
  );
  const page = parsed?.pages[0] ?? cited.page;
  return { filename: parsed?.filename ?? cited.filename, page };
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
    const { tableText, bibliography } = tableAndBibliography(content);

    for (const row of parsed.rows) {
      const source = citedSourceForRow(
        Object.values(row),
        bibliography,
        args.attachmentFilenames
      );
      const pageText = source
        ? pageByKey.get(`${source.filename.toLowerCase()}::${source.page}`) ?? ""
        : "";
      const pageDates = pageText ? extractPageDates(pageText) : [];

      for (const col of spec.columns) {
        const raw = (row[col.id] ?? "").trim();
        if (isBlankOrPlaceholderCell(raw)) continue;
        const ymd = elrYmdKey(raw);
        if (!ymd) continue;
        if (!source || !pageText) continue;

        const located = locateIn(tableText, raw);

        if (col.kind === "nextDue" && !pageContainsYmd(pageText, ymd)) {
          findings.push({
            section: spec.section,
            contentPath: "table",
            anchorText: located.anchorText,
            message: `${col.label} ${raw} is not printed on ${source.filename}, p. ${source.page}. Next due is SOP/DP/QA/014 §7.17.17 arithmetic — do not cite a page that does not print it.`,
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
            message: `${col.label} ${raw} is not on ${source.filename}, p. ${source.page}. Leave the cell blank rather than inventing a date.`,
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
            message: `${col.label} ${raw} is not the labelled completion date on ${source.filename}, p. ${source.page} (that page has more than one date). Use ${expected}. Copy-issue stamps, printer dates, and vacuum printouts are never this cell.`,
            severity: "major",
            kind: "needs_human",
            metadata: { ...located.metadata, check: "labelled_cell" },
          });
        }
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
    const { bibliography } = tableAndBibliography(content);
    for (const row of parsed.rows) {
      const source = citedSourceForRow(
        Object.values(row),
        bibliography,
        ctx.attachmentFilenames
      );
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
