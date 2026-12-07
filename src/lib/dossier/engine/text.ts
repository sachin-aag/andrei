import type { CheckDocument, Citation } from "@/lib/dossier/engine/types";

/**
 * Line and section view of a document's text. Word tables arrive one cell
 * per line (mammoth), so checks read "label line → value line" pairs and
 * section headings ("12.1 Analytical performance") give citations a place.
 */

export type Section = {
  /** "12.1" */
  number: string;
  /** "Analytical performance" */
  title: string;
  /** "12.1 Analytical performance" */
  heading: string;
  /** Line index of the heading; the section runs until the next heading. */
  start: number;
  end: number;
};

export type DocumentLines = {
  lines: string[];
  sections: Section[];
  sectionAt(lineIndex: number): Section | null;
  /** Sections whose number is `number` or starts with `number.` */
  sectionByNumber(number: string): Section | null;
  sectionText(section: Section): string;
};

const HEADING = /^(\d{1,2}(?:\.\d{1,2}){0,3})\s+([A-Z(][^\n]{1,100})$/;

function isHeading(line: string): RegExpExecArray | null {
  const match = HEADING.exec(line);
  if (!match) return null;
  const title = match[2]!;
  // Table rows and sentences: "15 CT serovars … (100%).", "2 × 1,100 µL".
  if (/[.;:]$/.test(title) || title.length > 90) return null;
  if (/^[A-Z]{2,}\b/.test(title) && !/^(GSPR|IFU|PMS|PMPF|PSUR|SSP|PER|PEP|UDI|EU|CE|NB|CS|CER|CEP|PMCF|SSCP|CMR|MR|MRI|EO|ETO|EtO|EMC|HF|RF|ESU|UV|US|USA|FDA|MDSW|SOTA|SBOM|IEC|ISO|EN|ASTM|BOM|DHF|DMR|FMEA|GMDN|EMDN|SRN|SAL|PFA|LAL|IVD|MDR)\b/.test(title)) return null;
  // Values, not headings: "10 IFU/mL …", "5 CFU/mL", "2 × 1,100 µL".
  if (/^[A-Za-zµμ]+\s*\/\s*[A-Za-zµμ]+/.test(title)) return null;
  return match;
}

const cache = new WeakMap<object, DocumentLines>();

export function documentLines(doc: Pick<CheckDocument, "text">): DocumentLines {
  const cached = cache.get(doc.text);
  if (cached) return cached;
  const lines = doc.text.body.split("\n").map((line) => line.trim());
  const sections: Section[] = [];
  let lastTop = 0;
  lines.forEach((line, index) => {
    const match = isHeading(line);
    if (!match) return;
    const number = match[1]!;
    const top = Number(number.split(".")[0]);
    // Numbered headings only move forward, by small steps, and never repeat;
    // anything else is a table cell or a value.
    if (top < lastTop || top > 40 || top > lastTop + 3) return;
    if (sections.some((section) => section.number === number)) return;
    lastTop = top;
    sections.push({ number, title: match[2]!.trim(), heading: line, start: index, end: lines.length });
  });
  for (let i = 0; i < sections.length - 1; i += 1) sections[i]!.end = sections[i + 1]!.start;
  const view: DocumentLines = {
    lines,
    sections,
    sectionAt(lineIndex) {
      let found: Section | null = null;
      for (const section of sections) {
        if (section.start <= lineIndex) found = section;
        else break;
      }
      return found;
    },
    sectionByNumber(number) {
      return sections.find((s) => s.number === number) ?? null;
    },
    sectionText(section) {
      // Include subsections ("8" covers "8.1", "8.2").
      const last = [...sections].reverse().find((s) => s.number === section.number || s.number.startsWith(`${section.number}.`));
      const end = last ? last.end : section.end;
      return lines.slice(section.start, end).join("\n");
    },
  };
  cache.set(doc.text, view);
  return view;
}

/** Top-level section numbers present in a document ("1".."9"), for "§10 does not exist". */
export function topLevelSectionNumbers(doc: Pick<CheckDocument, "text">): Set<string> {
  const numbers = new Set<string>();
  for (const section of documentLines(doc).sections) {
    numbers.add(section.number);
    numbers.add(section.number.split(".")[0]!);
  }
  return numbers;
}

/** Line index of the first line containing `needle` (case-sensitive), or -1. */
export function findLine(doc: Pick<CheckDocument, "text">, needle: string, from = 0): number {
  const { lines } = documentLines(doc);
  for (let i = from; i < lines.length; i += 1) if (lines[i]!.includes(needle)) return i;
  return -1;
}

/** Value cell after a label cell ("Basic UDI-DI" → next non-empty line). */
export function labelledValues(doc: Pick<CheckDocument, "text">, label: RegExp): { value: string; line: number }[] {
  const { lines } = documentLines(doc);
  const out: { value: string; line: number }[] = [];
  lines.forEach((line, index) => {
    if (!label.test(line)) return;
    // "Basic UDI-DI: X" on one line, or a table cell pair (label line, value line).
    const inline = line.replace(label, "").replace(/^[\s:–-]+/, "").trim();
    if (inline) {
      out.push({ value: inline, line: index });
      return;
    }
    const next = lines.slice(index + 1).findIndex((candidate) => candidate.length > 0);
    if (next >= 0) out.push({ value: lines[index + 1 + next]!, line: index + 1 + next });
  });
  return out;
}

export function citeLine(
  doc: CheckDocument,
  lineIndex: number,
  role: Citation["role"],
  options: { quote?: string; value?: string } = {}
): Citation {
  const view = documentLines(doc);
  const section = view.sectionAt(lineIndex);
  const line = view.lines[lineIndex] ?? "";
  // A heading alone says nothing: cite what the section says instead
  // (absence findings point at the section the item was looked for in).
  const isHeading = section != null && section.start === lineIndex;
  if (isHeading && (options.quote === undefined || normalizeSpace(options.quote) === normalizeSpace(line))) {
    const excerpt = sectionExcerpt(view, section);
    if (excerpt) {
      return {
        versionId: doc.versionId,
        docNumber: doc.docNumber,
        filename: doc.filename,
        section: section.heading,
        quote: excerpt,
        value: options.value,
        role,
        excerpt: true,
      };
    }
  }
  return {
    versionId: doc.versionId,
    docNumber: doc.docNumber,
    filename: doc.filename,
    section: section?.heading ?? null,
    quote: options.quote ?? line,
    value: options.value,
    role,
  };
}

const EXCERPT_CHARS = 320;

/** Opening lines of a section's body (whole lines, verbatim), or null when the section is empty. */
function sectionExcerpt(view: DocumentLines, section: Section): string | null {
  const body = view.lines.slice(section.start + 1, section.end).filter((l) => l.trim().length > 0);
  if (body.length === 0) return null;
  const kept: string[] = [];
  let length = 0;
  for (const line of body) {
    if (kept.length > 0 && length + line.length > EXCERPT_CHARS) break;
    kept.push(line);
    length += line.length + 1;
  }
  return kept.join("\n");
}

/** Cite a verbatim quote; returns null when the quote is not in the document (citation guard). */
export function citeQuote(
  doc: CheckDocument,
  quote: string,
  role: Citation["role"],
  value?: string
): Citation | null {
  const trimmed = quote.trim();
  if (!trimmed) return null;
  const { lines } = documentLines(doc);
  let index = lines.findIndex((line) => line.includes(trimmed));
  if (index < 0) {
    // Quotes can span table cells or wrapped lines: search the joined text.
    const flat = normalizeSpace(doc.text.body);
    if (!flat.includes(normalizeSpace(trimmed))) {
      if (!normalizeSpace(doc.text.headers).includes(normalizeSpace(trimmed))) return null;
      return { versionId: doc.versionId, docNumber: doc.docNumber, filename: doc.filename, section: "Page header", quote: trimmed, value, role };
    }
    // Locate by the first table cell / line of the quote so the citation keeps its section.
    const firstPart = normalizeSpace(trimmed.split(/[\t\n]/).find((part) => part.trim().length > 0) ?? trimmed);
    index = lines.findIndex((line) => normalizeSpace(line).includes(firstPart));
    if (index < 0) {
      const head = normalizeSpace(trimmed).slice(0, 24);
      index = lines.findIndex((line) => normalizeSpace(line).includes(head));
    }
  }
  return citeLine(doc, Math.max(0, index), role, { quote: trimmed, value });
}

export function normalizeSpace(value: string): string {
  return value.normalize("NFKC").replace(/\s+/g, " ").trim();
}

export function docLabel(doc: Pick<CheckDocument, "docNumber" | "title" | "filename">): string {
  if (doc.docNumber && doc.title) return `${doc.docNumber} (${doc.title})`;
  return doc.docNumber ?? doc.filename;
}
