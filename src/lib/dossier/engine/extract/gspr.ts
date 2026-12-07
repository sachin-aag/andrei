import { documentLines } from "@/lib/dossier/engine/text";
import type { CheckDocument } from "@/lib/dossier/engine/types";

/**
 * GSPR checklist rows from a Word table read one cell per line. A row
 * starts with a GSPR number cell ("9.1(a) – precision", "10.1–10.4",
 * "20.4.1") followed by an applicability cell (Y / N / N/A). Column order
 * comes from the header row, so "Evidence" and "Justification" are found
 * by name. Empty cells are dropped by the Word reader, so an N/A row with
 * no justification simply ends early.
 */

export type GsprRow = {
  /** As written: "9.1(a) – precision". */
  id: string;
  /** "9.1(a)" */
  key: string;
  applies: "yes" | "no" | "partly";
  cells: string[];
  evidence: string;
  justification: string;
  /** Line index of the row's first cell. */
  line: number;
  /** Line index of the evidence / justification cell (citation anchor). */
  evidenceLine: number | null;
  justificationLine: number | null;
};

const ROW_ID = /^(\d{1,2}(?:\.\d{1,2}){0,3}(?:\([a-z]{1,2}\))?(?:\s*[–-]\s*\d{1,2}(?:\.\d{1,2}){0,3})?)(?:\s*[–-]\s*[a-z].*)?$/i;
const APPLIES = /^(y|yes|n|no|n\/a|na|not applicable|partly|partial)$/i;

function appliesValue(cell: string): GsprRow["applies"] {
  if (/^(y|yes)$/i.test(cell)) return "yes";
  if (/^part/i.test(cell)) return "partly";
  return "no";
}

const EMPTY = /^[—–-]?$/;

export function parseGsprRows(doc: CheckDocument): GsprRow[] {
  const { lines } = documentLines(doc);
  const header = lines.findIndex((line, index) => /^applies$|^applicable/i.test(line) && index > 0);
  if (header < 0) return [];
  // Header cells: from the cell before "Applies" up to the first row start.
  const headerStart = header - 1;
  let headerEnd = header + 1;
  while (headerEnd < lines.length && !(ROW_ID.test(lines[headerEnd]!) && APPLIES.test(lines[headerEnd + 1] ?? ""))) headerEnd += 1;
  const columns = lines.slice(headerStart, headerEnd);
  const evidenceColumn = columns.findIndex((c) => /evidence|document|reference/i.test(c));
  const justificationColumn = columns.findIndex((c) => /justification|reason|rationale/i.test(c));

  const starts: number[] = [];
  for (let i = headerEnd; i < lines.length - 1; i += 1) {
    if (ROW_ID.test(lines[i]!) && APPLIES.test(lines[i + 1]!)) starts.push(i);
  }
  const rows: GsprRow[] = [];
  starts.forEach((start, n) => {
    let end = starts[n + 1] ?? lines.length;
    // After the last row the table ends at the next section heading ("4 Common specifications").
    if (n === starts.length - 1) {
      const heading = lines.slice(start + 2).findIndex((line) => /^\d{1,2}\s+[A-Z][a-z]+(\s+[a-z]+)*$/.test(line));
      if (heading >= 0) end = start + 2 + heading;
    }
    const cells = lines.slice(start, Math.min(end, start + columns.length));
    const id = cells[0]!;
    const applies = appliesValue(cells[1]!);
    const cellAt = (column: number) => (column >= 0 && column < cells.length ? cells[column]! : "");
    const evidence = cellAt(evidenceColumn);
    // N/A rows: the justification is the last cell, after the empty method / standard / evidence cells.
    let justification = cellAt(justificationColumn);
    if (applies !== "yes" && !justification) {
      const last = cells[cells.length - 1] ?? "";
      if (cells.length > 2 && !EMPTY.test(last)) justification = last;
    }
    rows.push({
      id,
      key: ROW_ID.exec(id)![1]!.replace(/\s+/g, ""),
      applies,
      cells,
      evidence: EMPTY.test(evidence) ? "" : evidence,
      justification: EMPTY.test(justification) ? "" : justification,
      line: start,
      evidenceLine: evidenceColumn >= 0 && evidenceColumn < cells.length ? start + evidenceColumn : null,
      justificationLine: justification ? start + cells.lastIndexOf(justification) : null,
    });
  });
  return rows;
}
