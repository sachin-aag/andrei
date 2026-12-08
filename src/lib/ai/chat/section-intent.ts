import type { DocumentType, SectionType } from "@/db/schema";
import { getDocumentType } from "@/lib/document-types";
import {
  EMPTY_QSR_CONTENT,
  sectionForQsrFormTableNumber,
} from "@/lib/document-types/qsr/sections";
import { orderedSectionContents } from "@/lib/suggestions/document-table-number";
import { sectionForPrintedTableNumber } from "@/lib/suggestions/table-operation";

type SectionHit = {
  section: SectionType;
  count: number;
  earliest: number;
};

export type SectionIntentContext = {
  /** Live section bodies. Used to map "table 4" to the printed caption. */
  sections?: Partial<Record<SectionType, unknown>>;
};

function firstMatchIndex(text: string, pattern: RegExp): number {
  const flags = pattern.flags.replaceAll("g", "");
  const copy = new RegExp(pattern.source, flags);
  const match = copy.exec(text);
  return match?.index ?? -1;
}

const OUTLINE_NUMBER_LIST_RE =
  /\b(?:draft|fill|populate|complete|sections?)\b[\s\w,]{0,48}?(\d+(?:\.\d+)?(?:\s*(?:,|&|and)\s*(?:and\s+)?\d+(?:\.\d+)?)+)/gi;

const PRINTED_TABLE_LIST_RE =
  /\b(?:draft|fill|populate|complete|edit)\b[\s\w,]{0,48}?\btables?\s+(\d+(?:\s*(?:,|&|and)\s*(?:and\s+)?\d+)*)/gi;

function outlineNumberFromLabel(label: string): string | null {
  const match = label.trim().match(/^(\d+(?:\.\d+)*)\b/);
  return match?.[1] ?? null;
}

function outlineNumberMatches(userNum: string, labelNum: string): boolean {
  if (userNum === labelNum) return true;
  return !userNum.includes(".") && labelNum.startsWith(`${userNum}.`);
}

/** "draft 2,3,4" / "section 3 and 4" → Contents numbers in mention order. */
function listedOutlineNumbers(
  text: string
): Array<{ number: string; index: number }> {
  const found: Array<{ number: string; index: number }> = [];
  const seen = new Set<string>();
  for (const match of text.matchAll(OUTLINE_NUMBER_LIST_RE)) {
    const blob = match[1] ?? "";
    const full = match[0] ?? "";
    if (/\btables?\s+\d/i.test(full)) continue;
    const blobIndex = (match.index ?? 0) + Math.max(0, full.indexOf(blob));
    let cursor = 0;
    for (const part of blob.split(/\s*(?:,|&|and)\s*/i)) {
      const n = part.trim();
      if (!/^\d+(?:\.\d+)?$/.test(n)) continue;
      const local = blob.indexOf(n, cursor);
      const index = blobIndex + (local >= 0 ? local : 0);
      cursor = (local >= 0 ? local : cursor) + n.length;
      if (seen.has(n)) continue;
      seen.add(n);
      found.push({ number: n, index });
    }
  }
  return found;
}

/** "table 4" / "tables 3 and 4" → printed Table N in mention order. */
function listedPrintedTables(
  text: string
): Array<{ number: number; index: number }> {
  const found: Array<{ number: number; index: number }> = [];
  const seen = new Set<number>();
  for (const match of text.matchAll(PRINTED_TABLE_LIST_RE)) {
    const blob = match[1] ?? "";
    const full = match[0] ?? "";
    const blobIndex = (match.index ?? 0) + Math.max(0, full.indexOf(blob));
    let cursor = 0;
    for (const part of blob.split(/\s*(?:,|&|and)\s*/i)) {
      const n = part.trim();
      if (!/^\d+$/.test(n)) continue;
      const value = Number(n);
      const local = blob.indexOf(n, cursor);
      const index = blobIndex + (local >= 0 ? local : 0);
      cursor = (local >= 0 ? local : cursor) + n.length;
      if (seen.has(value)) continue;
      seen.add(value);
      found.push({ number: value, index });
    }
  }
  return found;
}

function sectionsForPrintedTables(
  documentType: DocumentType,
  sections: Partial<Record<SectionType, unknown>> | undefined
): Partial<Record<string, unknown>> {
  if (sections && Object.keys(sections).length > 0) return sections;
  if (documentType === "qualification_summary_report") return EMPTY_QSR_CONTENT;
  return {};
}

function addHit(
  hits: SectionHit[],
  bySection: Map<SectionType, SectionHit>,
  section: SectionType,
  index: number
): void {
  const existing = bySection.get(section);
  if (existing) {
    existing.count += 1;
    if (index < existing.earliest) existing.earliest = index;
    return;
  }
  const hit = { section, count: 1, earliest: index };
  hits.push(hit);
  bySection.set(section, hit);
}

function sectionHitsFromText(
  text: string,
  documentType: DocumentType,
  context?: SectionIntentContext
): SectionHit[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  const def = getDocumentType(documentType);
  const patterns = def.chat.sectionIntentPatterns;
  const hits: SectionHit[] = [];
  const bySection = new Map<SectionType, SectionHit>();
  for (const [section, sectionPatterns] of patterns) {
    let count = 0;
    let earliest = Number.POSITIVE_INFINITY;
    for (const pattern of sectionPatterns) {
      const index = firstMatchIndex(trimmed, pattern);
      if (index < 0) continue;
      count += 1;
      if (index < earliest) earliest = index;
    }
    if (count > 0) {
      const hit = { section, count, earliest };
      hits.push(hit);
      bySection.set(section, hit);
    }
  }

  const printedContents = orderedSectionContents({
    documentType,
    sections: sectionsForPrintedTables(documentType, context?.sections),
  });
  for (const listed of listedPrintedTables(trimmed)) {
    const section = (
      documentType === "qualification_summary_report"
        ? sectionForQsrFormTableNumber(listed.number)
        : sectionForPrintedTableNumber(printedContents, listed.number)
    ) as SectionType | undefined;
    if (!section) continue;
    addHit(hits, bySection, section, listed.index);
  }

  for (const listed of listedOutlineNumbers(trimmed)) {
    for (const section of def.sections) {
      if (!section.editable || section.virtual) continue;
      const labelNum = outlineNumberFromLabel(section.label);
      if (!labelNum || !outlineNumberMatches(listed.number, labelNum)) {
        continue;
      }
      addHit(hits, bySection, section.key, listed.index);
    }
  }
  return hitsInThisReport(hits, documentType, context);
}

/**
 * A Document's patterns cover every gallery template's sections, so "purpose"
 * matches a dozen templates. Keep only the sections this report has, or the
 * remaining-section queue fills with sections nobody can draft.
 */
function hitsInThisReport(
  hits: SectionHit[],
  documentType: DocumentType,
  context?: SectionIntentContext
): SectionHit[] {
  if (documentType !== "generic_document" || !context?.sections) return hits;
  const present = new Set(Object.keys(context.sections));
  if (present.size === 0) return hits;
  return hits.filter((hit) => present.has(hit.section));
}

/** Best-effort section intent from the user's message (null if unclear). */
export function detectSectionIntentFromText(
  text: string,
  documentType: DocumentType = "investigation_report",
  context?: SectionIntentContext
): SectionType | null {
  const hits = sectionHitsFromText(text, documentType, context);
  if (hits.length === 0) return null;
  hits.sort((a, b) => b.count - a.count || a.earliest - b.earliest);
  return hits[0]?.section ?? null;
}

/**
 * Every section named in the message, in first-mention order. Used to seed a
 * remaining-section queue for "draft 5.2, 5.3, 5.4" without filling the rest
 * of the report.
 */
export function detectSectionIntentsFromText(
  text: string,
  documentType: DocumentType = "investigation_report",
  context?: SectionIntentContext
): SectionType[] {
  return sectionHitsFromText(text, documentType, context)
    .toSorted((a, b) => a.earliest - b.earliest)
    .map((hit) => hit.section);
}
