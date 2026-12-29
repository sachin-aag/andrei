import { parseElrIdentityDate } from "@/lib/document-types/elr/financial-year";
import { hasReference } from "@/lib/document-types/elr/matrix-parser";

// Date patterns matched by the scanner:
// - DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY (and 2-digit years)
// - YYYY-MM-DD (ISO)
// - DD Mon YYYY, DD-Mon-YYYY (with day)
// - Month YYYY, Month-YYYY (without day, e.g., "May 2024", "December-2024")
const DATE_SCAN =
  /\b(?:\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}[ ./-]+[A-Za-z]{3,9}[ ./-]+\d{2,4}|[A-Za-z]{3,9}[./-\s]+\d{4})\b/g;

const PLACEHOLDER_CELL = /<[^<>]+>|\[[^\]]*(?:<\s*)?to be filled/i;

/** Inline citation markers like [1], [2], [1,2], [1] [2] */
const INLINE_CITATION_MARKER = /\s*\[\s*\d+(?:\s*,\s*\d+)*\s*\](?:\s*\[\s*\d+(?:\s*,\s*\d+)*\s*\])*/g;

export type ElrYmd = { year: number; month: number; day: number };

export type PageDateHit = {
  text: string;
  start: number;
  ymd: string;
};

export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Strip inline citation markers like [1], [2], [1,2] from a string.
 * Used before parsing dates so "23/07/2026 [1]" becomes "23/07/2026".
 */
export function stripInlineCitationMarkers(raw: string): string {
  return raw.replace(INLINE_CITATION_MARKER, "").trim();
}

export function elrYmdKey(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const stripped = stripInlineCitationMarkers(raw);
  const parsed = parseElrIdentityDate(stripped);
  if (!parsed) return null;
  return ymdString(parsed);
}

export function ymdString(parsed: ElrYmd): string {
  return `${parsed.year}-${pad2(parsed.month)}-${pad2(parsed.day)}`;
}

export function isBlankOrPlaceholderCell(cell: string): boolean {
  const t = cell.trim();
  if (!t) return true;
  if (PLACEHOLDER_CELL.test(t)) return true;
  return !hasReference(t);
}

export function extractPageDates(text: string): PageDateHit[] {
  const hits: PageDateHit[] = [];
  const seen = new Set<string>();
  DATE_SCAN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = DATE_SCAN.exec(text)) !== null) {
    const ymd = elrYmdKey(match[0]);
    if (!ymd) continue;
    const key = `${ymd}:${match.index}`;
    if (seen.has(key)) continue;
    seen.add(key);
    hits.push({ text: match[0], start: match.index, ymd });
  }
  return hits;
}

export function pageContainsYmd(page: string, ymd: string): boolean {
  return extractPageDates(page).some((hit) => hit.ymd === ymd);
}
