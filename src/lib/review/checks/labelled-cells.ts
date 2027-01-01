/**
 * Generalized header-driven labelled-cell review check.
 *
 * Works across all document types with structured tables (except ELR, which
 * has its own battle-tested `elr-labelled-cells.ts`). Classifies columns
 * by header using a date taxonomy and verifies each cell against its inline
 * citation.
 */
import type { JSONContent } from "@tiptap/core";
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
import { locateFieldsForMatch } from "../locate";
import type { ReviewCheckResult, ReviewFindingDraft, ReviewRunContext } from "../types";
import {
  elrYmdKey,
  extractPageDates,
  isBlankOrPlaceholderCell,
  pageContainsYmd,
  stripInlineCitationMarkers,
} from "./elr-dates";
import { RICH_FIELD_PATHS } from "@/lib/ai/suggest-target-fields";

/**
 * Header classification taxonomy for date columns.
 * - completedDate: Past/record dates (Effective Date, Approval Date, Date Completed)
 * - nextDue: Due/cadence dates derived by arithmetic (Next Due Date, Review Due Date)
 */
type DateColumnKind = "completedDate" | "nextDue";

/**
 * Patterns for future/action dates that should NOT be verified against cited pages.
 * These are CAPA target dates, action plan due dates, etc. — not evidence dates.
 * Checked FIRST to exclude before classification.
 */
const SKIP_DATE_PATTERNS = [
  /target\s+(?:completion\s+)?date/i,
  /capa\s+due/i,
  /action\s+due\s+date/i,
];

/** Patterns to identify completion/approval dates vs due dates by header text. */
const COMPLETION_DATE_PATTERNS = [
  /effective\s+date/i,
  /approval\s+date/i,
  /approved\s+date/i,
  /date\s+completed/i,
  /completion\s+date/i,
  /closure\s+date/i,
  /date\s+of\s+approval/i,
  /approved\s+on/i,
  /date\s+approved/i,
  /done\s+date/i,
  /cal\.?\s+done\s+date/i,
  /pm\s+completed\s+date/i,
  /last\s+validation/i,
  /date\s+initiated/i,
  /date\s+closed/i,
  /sign\s*\/\s*date/i,
  /inspection\s+date/i,
  /revision\s+date/i,
  // Bare "Date" column header (common in FIR, QRA)
  /^date$/i,
];

const DUE_DATE_PATTERNS = [
  /next\s+due/i,
  /due\s+date/i,
  /review\s+due/i,
  /reassessment\s+due/i,
  /cal\.?\s+due\s+date/i,
  /pm\s+due\s+date/i,
  /revalidation\s+due/i,
  /calibration\s+due/i,
  /next\s+review/i,
];

/** Classify a column header as a date column type, or null if not a date column. */
function classifyDateColumn(header: string): DateColumnKind | null {
  const normalized = header.trim().toLowerCase();

  // Check skip patterns FIRST — future/action dates should not be verified
  for (const pattern of SKIP_DATE_PATTERNS) {
    if (pattern.test(normalized)) return null;
  }

  // Check completion/record date patterns
  for (const pattern of COMPLETION_DATE_PATTERNS) {
    if (pattern.test(normalized)) return "completedDate";
  }

  // Check due/cadence date patterns
  for (const pattern of DUE_DATE_PATTERNS) {
    if (pattern.test(normalized)) return "nextDue";
  }

  return null;
}

/** Labels that indicate a date is a stamp/copy-issue, not the official date. */
const STAMP_LABEL =
  /issued\s+by\s+qa|copy[-\s]?issue|printer|print(?:ed|out)|vacuum|form\s+rev|revision\s+date|\brev(?:ision)?\s*(?:no\.?|date)/i;

/** Labels that indicate the official completion/effective date. */
const COMPLETION_LABEL =
  /effective\s+date|approval\s+date|date\s+completed|completion\s+date|date\s+of\s+approval|approved\s+on|date\s+approved/i;

type PageQuote = { filename: string; page: number; text: string };

/**
 * Get all rich field paths for a section from RICH_FIELD_PATHS registry.
 * Falls back to ["table", "narrative"] if not registered.
 */
function getRichFieldsForSection(sectionKey: string): readonly string[] {
  const paths = RICH_FIELD_PATHS[sectionKey];
  if (paths && paths.length > 0) return paths;
  return ["table", "narrative"];
}

/**
 * Expand indexed field patterns like "items.[]" to concrete paths.
 * For example, "items.[]" with 3 items becomes ["items.0", "items.1", "items.2"].
 */
function expandFieldPaths(
  paths: readonly string[],
  content: Record<string, unknown>
): string[] {
  const expanded: string[] = [];
  for (const path of paths) {
    if (path.includes("[]")) {
      const prefix = path.replace(/\.\[\]$/, "");
      const arr = content[prefix];
      if (Array.isArray(arr)) {
        for (let i = 0; i < arr.length; i++) {
          expanded.push(`${prefix}.${i}`);
        }
      }
    } else {
      expanded.push(path);
    }
  }
  return expanded;
}

/** Extract text and bibliography from ALL rich fields in a section. */
function extractAllFieldText(
  sectionKey: string,
  content: unknown
): { combinedText: string; bibliography: string; fieldTexts: Map<string, string> } {
  if (!content || typeof content !== "object") {
    return { combinedText: "", bibliography: "", fieldTexts: new Map() };
  }
  const record = content as Record<string, unknown>;
  const basePaths = getRichFieldsForSection(sectionKey);
  const paths = expandFieldPaths(basePaths, record);
  
  const fieldTexts = new Map<string, string>();
  const allText: string[] = [];
  
  for (const path of paths) {
    const doc = getRichFieldValue(record, path);
    const text = flattenForAnchor(doc).text;
    if (text.trim()) {
      fieldTexts.set(path, text);
      allText.push(text);
    }
  }
  
  const combinedText = allText.join("\n\n");
  const start = trailingCitationListStart(combinedText);
  const bibliography = start >= 0 ? combinedText.slice(start) : "";
  
  return { combinedText, bibliography, fieldTexts };
}

/**
 * Extract a date (YYYY-MM-DD key) from a cell value that may contain compound
 * content like "IQ-001 / 12-Mar-2025 [2]" or "May 2024 [3]".
 * Uses extractPageDates after stripping citation markers.
 */
function extractCellDateYmd(cellValue: string): string | null {
  // First try the standard elrYmdKey (handles most date formats)
  const direct = elrYmdKey(cellValue);
  if (direct) return direct;
  
  // For compound cells, strip citation markers and extract dates
  const stripped = stripInlineCitationMarkers(cellValue);
  const dates = extractPageDates(stripped);
  if (dates.length > 0) return dates[0]!.ymd;
  
  // Try Month YYYY format (e.g., "May 2024", "May-2024")
  const monthYearMatch = stripped.match(
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)[.\-\s]+(\d{4})\b/i
  );
  if (monthYearMatch) {
    const monthStr = monthYearMatch[1]!.toLowerCase().slice(0, 3);
    const monthMap: Record<string, number> = {
      jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
      jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
    };
    const month = monthMap[monthStr];
    const year = parseInt(monthYearMatch[2]!, 10);
    if (month && year >= 1900 && year <= 2100) {
      // For Month YYYY, use day 1 as the date
      return `${year}-${String(month).padStart(2, "0")}-01`;
    }
  }
  
  return null;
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
 */
function citedSourceForCell(
  cellValue: string,
  tableAndNarrativeText: string,
  knownFilenames: readonly string[]
): { filename: string; page: number } | null {
  const markerMatch = cellValue.match(/\[[\d,\s]+\]/);
  if (!markerMatch) return null;

  const citationNumbers = citationNumbersFromMarker(markerMatch[0]);
  if (citationNumbers.length === 0) return null;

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

/** Extract inline-cited dates from narrative text. */
function narrativeCitedDates(
  narrativeText: string
): Array<{ dateText: string; ymd: string; citationNumber: number; start: number }> {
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

/** Map citation numbers to source file/page from bibliography. */
function narrativeCitationSources(
  bibliography: string,
  knownFilenames: readonly string[]
): Map<number, { filename: string; page: number }> {
  const sources = new Map<number, { filename: string; page: number }>();
  const lines = bibliography.split("\n");
  let citationNumber = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^(citations|references)\s*:?\s*$/i.test(trimmed)) continue;

    const numberMatch = trimmed.match(/^(?:\[?(\d+)\]?[.)\s]?\s*)/);
    let explicitNumber: number | undefined;
    let citationPart = trimmed;
    if (numberMatch && numberMatch[1]) {
      explicitNumber = parseInt(numberMatch[1], 10);
      citationPart = trimmed.slice(numberMatch[0].length);
    }

    const bracketMatch = citationPart.match(/\[([^\]]+,\s*p\.?\s*\d+)\]/i);
    if (!bracketMatch) continue;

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

/** Extract table rows from TipTap table content. */
function extractTableRows(doc: JSONContent | null): Array<{ headers: string[]; dataRows: string[][] }> {
  const tables: Array<{ headers: string[]; dataRows: string[][] }> = [];
  if (!doc?.content) return tables;

  for (const node of doc.content) {
    if (node.type !== "table" || !node.content) continue;

    const headers: string[] = [];
    const dataRows: string[][] = [];

    for (let rowIdx = 0; rowIdx < node.content.length; rowIdx++) {
      const row = node.content[rowIdx];
      if (row?.type !== "tableRow" || !row.content) continue;

      const cells: string[] = [];
      for (const cell of row.content) {
        const cellText = flattenForAnchor(cell).text.trim();
        cells.push(cellText);
      }

      if (rowIdx === 0 || (row.content[0]?.type === "tableHeader")) {
        // Header row
        if (headers.length === 0) {
          headers.push(...cells);
        }
      } else {
        dataRows.push(cells);
      }
    }

    if (headers.length > 0) {
      tables.push({ headers, dataRows });
    }
  }

  return tables;
}

type LabelledCellInfo = {
  section: string;
  field: string;
  cellValue: string;
  columnHeader: string;
  kind: DateColumnKind;
  ymd: string;
  citedSource: { filename: string; page: number };
};

/** Scan all sections for table cells with dates and citations. */
function scanLabelledCells(args: {
  sections: ReviewRunContext["sections"];
  attachmentFilenames: string[];
}): LabelledCellInfo[] {
  const cells: LabelledCellInfo[] = [];

  for (const [sectionKey, content] of Object.entries(args.sections)) {
    if (!content || typeof content !== "object") continue;
    const record = content as Record<string, unknown>;
    
    // Get all rich fields for this section from the registry
    const basePaths = getRichFieldsForSection(sectionKey);
    const fields = expandFieldPaths(basePaths, record);
    const { combinedText } = extractAllFieldText(sectionKey, content);

    for (const field of fields) {
      const doc = getRichFieldValue(record, field);
      const tables = extractTableRows(doc);
      
      for (const table of tables) {
        // Find date columns
        const dateColumns: Array<{ idx: number; header: string; kind: DateColumnKind }> = [];
        for (let i = 0; i < table.headers.length; i++) {
          const kind = classifyDateColumn(table.headers[i]!);
          if (kind) {
            dateColumns.push({ idx: i, header: table.headers[i]!, kind });
          }
        }

        // Check each data row's date columns
        for (const row of table.dataRows) {
          for (const col of dateColumns) {
            const cellValue = row[col.idx]?.trim() ?? "";
            if (isBlankOrPlaceholderCell(cellValue)) continue;

            // Extract date using compound-aware extractor
            const ymd = extractCellDateYmd(cellValue);
            if (!ymd) continue;

            // Get the citation source for this specific cell
            const citedSource = citedSourceForCell(cellValue, combinedText, args.attachmentFilenames);
            if (!citedSource) continue; // No citation marker to verify

            cells.push({
              section: sectionKey,
              field,
              cellValue,
              columnHeader: col.header,
              kind: col.kind,
              ymd,
              citedSource,
            });
          }
        }
      }
    }
  }

  return cells;
}

/** Generate findings for labelled cell issues. */
export function labelledCellFindings(args: {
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

  const cells = scanLabelledCells({
    sections: args.sections,
    attachmentFilenames: args.attachmentFilenames,
  });

  for (const cell of cells) {
    const pageKey = `${cell.citedSource.filename.toLowerCase()}::${cell.citedSource.page}`;
    const pageText = pageByKey.get(pageKey);
    if (!pageText) continue;

    const { fieldTexts } = extractAllFieldText(cell.section, args.sections[cell.section]);
    const fieldText = fieldTexts.get(cell.field) ?? "";
    const located = locateIn(fieldText, cell.cellValue);
    const pageDates = extractPageDates(pageText);

    if (cell.kind === "nextDue" && !pageContainsYmd(pageText, cell.ymd)) {
      findings.push({
        section: cell.section,
        contentPath: cell.field,
        anchorText: located.anchorText,
        message: `${cell.columnHeader} ${cell.cellValue} is not printed on ${cell.citedSource.filename}, p. ${cell.citedSource.page}. Due dates derived by arithmetic should not cite a page that does not print them.`,
        severity: "major",
        kind: "needs_human",
        metadata: { ...located.metadata, check: "derived_value" },
      });
      continue;
    }

    if (cell.kind === "completedDate" && !pageContainsYmd(pageText, cell.ymd)) {
      findings.push({
        section: cell.section,
        contentPath: cell.field,
        anchorText: located.anchorText,
        message: `${cell.columnHeader} ${cell.cellValue} is not on ${cell.citedSource.filename}, p. ${cell.citedSource.page}. Leave the cell blank rather than inventing a date.`,
        severity: "major",
        kind: "needs_human",
        metadata: { ...located.metadata, check: "invented_value" },
      });
      continue;
    }

    // For completed dates on pages with multiple dates, check the label
    if (cell.kind !== "completedDate" || pageDates.length < 2) continue;

    const savedHits = pageDates.filter((hit) => hit.ymd === cell.ymd);
    const completionHit = pageDates.find(
      (hit) => labelKindAt(pageText, hit.start) === "completion"
    );
    const savedIsStamp = savedHits.some(
      (hit) => labelKindAt(pageText, hit.start) === "stamp"
    );

    if (savedIsStamp || (completionHit && completionHit.ymd !== cell.ymd)) {
      const expected = completionHit?.text ?? "the date next to Effective Date / Approval Date";
      findings.push({
        section: cell.section,
        contentPath: cell.field,
        anchorText: located.anchorText,
        message: `${cell.columnHeader} ${cell.cellValue} is not the labelled completion date on ${cell.citedSource.filename}, p. ${cell.citedSource.page} (that page has more than one date). Use ${expected}. Copy-issue stamps, printer dates, and vacuum printouts are never this cell.`,
        severity: "major",
        kind: "needs_human",
        metadata: { ...located.metadata, check: "labelled_cell" },
      });
    }
  }

  // Check narrative fields for derived dates cited to wrong pages
  // Skip fields that contain tables (they're handled by scanLabelledCells above)
  for (const [sectionKey, content] of Object.entries(args.sections)) {
    const { combinedText, bibliography, fieldTexts } = extractAllFieldText(sectionKey, content);
    if (!combinedText?.trim()) continue;

    // Check each field's narrative text for dates
    const record = content as Record<string, unknown>;
    for (const [fieldPath, fieldText] of fieldTexts) {
      // Skip fields that contain tables - table cells are verified above
      const fieldDoc = getRichFieldValue(record, fieldPath);
      const fieldTables = extractTableRows(fieldDoc);
      if (fieldTables.length > 0) continue;

      const citedDates = narrativeCitedDates(fieldText);
      const citeSources = narrativeCitationSources(bibliography, args.attachmentFilenames);

      for (const { dateText, ymd, citationNumber } of citedDates) {
        const source = citeSources.get(citationNumber);
        if (!source) continue;

        const pageKey = `${source.filename.toLowerCase()}::${source.page}`;
        const pageText = pageByKey.get(pageKey);
        if (!pageText) continue;

        if (pageContainsYmd(pageText, ymd)) continue;

        const located = locateIn(fieldText, dateText);
        findings.push({
          section: sectionKey,
          contentPath: fieldPath,
          anchorText: located.anchorText,
          message: `Narrative date ${dateText} is not printed on ${source.filename}, p. ${source.page}. If this is a derived due date, do not cite a page that does not print it.`,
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

  for (const [sectionKey, content] of Object.entries(ctx.sections)) {
    if (!content || typeof content !== "object") continue;
    const record = content as Record<string, unknown>;

    // Get all rich fields for this section from the registry
    const basePaths = getRichFieldsForSection(sectionKey);
    const fields = expandFieldPaths(basePaths, record);
    const { combinedText } = extractAllFieldText(sectionKey, content);

    for (const field of fields) {
      const doc = getRichFieldValue(record, field);
      const tables = extractTableRows(doc);

      for (const table of tables) {
        const dateColumns: number[] = [];
        for (let i = 0; i < table.headers.length; i++) {
          if (classifyDateColumn(table.headers[i]!)) {
            dateColumns.push(i);
          }
        }

        for (const row of table.dataRows) {
          for (const colIdx of dateColumns) {
            const cellValue = row[colIdx]?.trim() ?? "";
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

/**
 * Check if a document type uses the generalized labelled-cells check.
 * ELR has its own battle-tested `report.elr.labelled_cells` check, so it
 * is excluded here to avoid duplicate "Labelled cells" checks.
 */
export function hasStructuredTables(documentType: string): boolean {
  // Document types that use the generalized labelled-cells check
  const typesWithTables = [
    // ELR is explicitly excluded — uses report.elr.labelled_cells instead
    "quality_risk_assessment",
    "qualification_summary_report",
    "cleaning_verification_protocol",
    "vendor_qualification",
    "failure_investigation_report",
    "design_verification",
    "mechanical_design_verification",
    "biocompatibility_assessment",
  ];
  return typesWithTables.includes(documentType);
}

export async function runLabelledCellsCheck(
  ctx: ReviewRunContext
): Promise<ReviewCheckResult> {
  // Skip for document types without structured tables
  if (!hasStructuredTables(ctx.documentType)) {
    return { findings: [] };
  }

  const pages = await loadCitedPages(ctx);
  return {
    findings: labelledCellFindings({
      sections: ctx.sections,
      attachmentFilenames: ctx.attachmentFilenames,
      pages,
    }),
  };
}
