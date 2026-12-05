import type { VersionText } from "@/lib/dossier/docx-text";

/**
 * Document-control fields (doc number, title, revision, issue date,
 * approver) from the control table, page header, body lines and filename.
 * Sources are kept separately; disagreements are surfaced as conflicts,
 * never resolved by guessing (Module 2 §4).
 */

export type DocControlSource = "control_table" | "header" | "body" | "filename";

export type DocControlValues = {
  docNumber: string | null;
  revision: string | null;
  issueDate: string | null;
};

export type DocControlConflict = {
  field: keyof DocControlValues;
  values: Partial<Record<DocControlSource, string>>;
};

export type DocControl = DocControlValues & {
  title: string | null;
  approver: string | null;
  sources: Partial<Record<DocControlSource, Partial<DocControlValues>>>;
  conflicts: DocControlConflict[];
};

/** Controlled document numbers such as ND-LB-201, SOP-QA-017, QAD-SOP-MS-001-F04. */
export const DOC_NUMBER_PATTERN = /\b[A-Z]{1,6}(?:-[A-Z]{1,6}){0,2}-\d{2,5}(?:-[A-Z]\d{1,3})?\b/;
const DOC_NUMBER_GLOBAL = new RegExp(DOC_NUMBER_PATTERN.source, "g");

const MONTHS: Record<string, string> = {
  jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
  jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12",
};

/** ISO date from "2026-09-15", "15.09.2026", "15/09/2026" or "20 Nov 2026". */
export function normalizeDocDate(raw: string): string | null {
  const text = raw.trim();
  let match = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(text);
  if (match) return `${match[1]}-${match[2]}-${match[3]}`;
  match = /\b(\d{1,2})[./](\d{1,2})[./](\d{4})\b/.exec(text);
  if (match) return `${match[3]}-${match[2]!.padStart(2, "0")}-${match[1]!.padStart(2, "0")}`;
  match = /\b(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?\s+(\d{4})\b/.exec(text);
  if (match && MONTHS[match[2]!.toLowerCase()]) {
    return `${match[3]}-${MONTHS[match[2]!.toLowerCase()]}-${match[1]!.padStart(2, "0")}`;
  }
  return null;
}

/** "Rev. C", "Revision E", "rev 0.3", "C" → "C" / "E" / "0.3". */
export function normalizeRevision(raw: string): string | null {
  const text = raw.trim();
  const labelled = /\b(?:rev(?:ision)?\.?)\s*[:#]?\s*([A-Z0-9][A-Z0-9.]{0,7})\b/i.exec(text);
  if (labelled) return labelled[1]!.replace(/\.$/, "");
  if (/^[A-Z0-9][A-Z0-9.]{0,5}$/.test(text)) return text.replace(/\.$/, "");
  return null;
}

function lines(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function valueAfterLabel(all: string[], label: RegExp): string | null {
  for (let i = 0; i < Math.min(all.length - 1, 60); i += 1) {
    if (label.test(all[i]!)) return all[i + 1] ?? null;
  }
  return null;
}

function fromControlTable(body: string[]): Partial<DocControlValues> & { approver?: string } {
  const docNumber = valueAfterLabel(body, /^(Document (ID|No\.?|number)|Doc(\.|ument)? ?ID)$/i);
  const revision = valueAfterLabel(body, /^(Revision|Rev\.?|Version)$/i);
  const date = valueAfterLabel(body, /^(Date of issue|Issue date|Effective date|Release date)$/i);
  const approver = valueAfterLabel(body, /^Approved by$/i);
  return {
    docNumber: docNumber && DOC_NUMBER_PATTERN.test(docNumber) ? DOC_NUMBER_PATTERN.exec(docNumber)![0] : undefined,
    revision: revision ? (normalizeRevision(revision) ?? undefined) : undefined,
    issueDate: date ? (normalizeDocDate(date) ?? undefined) : undefined,
    approver: approver ?? undefined,
  };
}

/** "Company | ND-LB-201 | Instructions for use | Rev. C | 2026-09-15" style header lines. */
function fromHeader(headerLines: string[]): Partial<DocControlValues> & { title?: string } {
  for (const line of headerLines) {
    if (!DOC_NUMBER_PATTERN.test(line) || !/\|/.test(line)) continue;
    const parts = line.split("|").map((part) => part.trim());
    const docIndex = parts.findIndex((part) => DOC_NUMBER_PATTERN.test(part));
    const revisionPart = parts.find((part) => /^rev(ision)?\.?\s/i.test(part));
    const datePart = parts.map(normalizeDocDate).find(Boolean);
    const title = parts[docIndex + 1] && !/^rev/i.test(parts[docIndex + 1]!) ? parts[docIndex + 1] : undefined;
    return {
      docNumber: DOC_NUMBER_PATTERN.exec(parts[docIndex]!)![0],
      revision: revisionPart ? (normalizeRevision(revisionPart) ?? undefined) : undefined,
      issueDate: datePart ?? undefined,
      title,
    };
  }
  return {};
}

/** Body lines such as "Date of issue: 20 Nov 2026 | Revision E" near the top. */
function fromBody(body: string[]): Partial<DocControlValues> {
  for (const line of body.slice(0, 15)) {
    if (!/revision|date of issue/i.test(line) || line.length > 160) continue;
    const revision = /\brevision\s+([A-Z0-9][A-Z0-9.]{0,7})\b/i.exec(line)?.[1];
    const date = /date of issue/i.test(line) ? normalizeDocDate(line) : null;
    if (revision || date) return { revision: revision ?? undefined, issueDate: date ?? undefined };
  }
  return {};
}

function fromFilename(filename: string): Partial<DocControlValues> {
  const base = filename.replace(/\.[a-z0-9]+$/i, "").replace(/_/g, " ");
  const docNumber = base.match(DOC_NUMBER_GLOBAL)?.[0];
  const revision = /\brev(?:ision)?[\s.-]*([A-Z0-9][A-Z0-9.]{0,5})\b/i.exec(base)?.[1];
  return { docNumber: docNumber ?? undefined, revision: revision ?? undefined };
}

function firstTitleLine(body: string[]): string | null {
  const line = body.find((candidate) => candidate.length > 3 && !/^(field|value)$/i.test(candidate));
  return line && line.length <= 160 ? line : null;
}

const PRIORITY: DocControlSource[] = ["control_table", "header", "body", "filename"];

export function extractDocControl(filename: string, text: Pick<VersionText, "body" | "headers">): DocControl {
  const body = lines(text.body);
  const header = lines(text.headers);
  const table = fromControlTable(body);
  const head = fromHeader(header);
  const sources: DocControl["sources"] = {
    control_table: { docNumber: table.docNumber, revision: table.revision, issueDate: table.issueDate },
    header: { docNumber: head.docNumber, revision: head.revision, issueDate: head.issueDate },
    body: fromBody(body),
    filename: fromFilename(filename),
  };
  for (const key of PRIORITY) {
    const values = sources[key]!;
    if (!values.docNumber && !values.revision && !values.issueDate) delete sources[key];
  }

  const pick = (field: keyof DocControlValues) => {
    for (const source of PRIORITY) {
      const value = sources[source]?.[field];
      if (value) return value;
    }
    return null;
  };

  const conflicts: DocControlConflict[] = [];
  for (const field of ["docNumber", "revision", "issueDate"] as const) {
    const seen: Partial<Record<DocControlSource, string>> = {};
    for (const source of PRIORITY) {
      const value = sources[source]?.[field];
      if (value) seen[source] = value;
    }
    if (new Set(Object.values(seen)).size > 1) conflicts.push({ field, values: seen });
  }

  return {
    docNumber: pick("docNumber"),
    revision: pick("revision"),
    issueDate: pick("issueDate"),
    title: firstTitleLine(body) ?? head.title ?? null,
    approver: table.approver ?? null,
    sources,
    conflicts,
  };
}

export type RevisionOrder = -1 | 0 | 1;

/**
 * Orders revision labels: numbers numerically (0.3 < 0.4 < 1 < 2), letters
 * alphabetically (B < C < AA). Returns null when the kinds differ.
 */
export function compareRevisions(a: string, b: string): RevisionOrder | null {
  if (a === b) return 0;
  const numA = /^\d+(\.\d+)*$/.test(a);
  const numB = /^\d+(\.\d+)*$/.test(b);
  if (numA && numB) {
    const pa = a.split(".").map(Number);
    const pb = b.split(".").map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
      const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
      if (diff !== 0) return diff < 0 ? -1 : 1;
    }
    return 0;
  }
  const letA = /^[A-Z]+$/i.test(a);
  const letB = /^[A-Z]+$/i.test(b);
  if (letA && letB) {
    const ua = a.toUpperCase();
    const ub = b.toUpperCase();
    if (ua.length !== ub.length) return ua.length < ub.length ? -1 : 1;
    return ua < ub ? -1 : ua > ub ? 1 : 0;
  }
  return null;
}
