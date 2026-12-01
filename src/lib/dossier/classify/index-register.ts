import { DOC_NUMBER_PATTERN, normalizeDocDate, normalizeRevision } from "@/lib/dossier/classify/doc-control";

/**
 * Reads a dossier's own index / document register (e.g. ND-TD-000):
 * expected documents, their current revision and date, and the Annex
 * reference. A strong rule signal for classification and the basis of the
 * "file revision vs index revision" conflict.
 */

export type IndexRegisterEntry = {
  docNumber: string;
  title: string;
  revision: string | null;
  issueDate: string | null;
  reference: string | null;
};

const EXACT_DOC_NUMBER = new RegExp(`^${DOC_NUMBER_PATTERN.source.replace(/^\\b|\\b$/g, "")}$`);

/** Word tables arrive one cell per line: Doc ID | Title | Rev | Date | Annex. */
export function parseIndexRegister(body: string): IndexRegisterEntry[] {
  const all = body
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const entries: IndexRegisterEntry[] = [];
  for (let i = 0; i < all.length - 2; i += 1) {
    const docNumber = all[i]!;
    if (!EXACT_DOC_NUMBER.test(docNumber)) continue;
    const title = all[i + 1]!;
    const revisionCell = all[i + 2]!;
    if (EXACT_DOC_NUMBER.test(title) || revisionCell.length > 8) continue;
    const revision = normalizeRevision(revisionCell);
    if (!revision) continue;
    const dateCell = all[i + 3] ?? "";
    const issueDate = normalizeDocDate(dateCell);
    const refCell = issueDate ? all[i + 4] : all[i + 3];
    const reference = refCell && !EXACT_DOC_NUMBER.test(refCell) && refCell !== "—" && refCell.length < 80 ? refCell : null;
    if (entries.some((entry) => entry.docNumber === docNumber)) continue;
    entries.push({ docNumber, title, revision, issueDate, reference });
  }
  return entries;
}

/** An index is a document whose title or register says so and lists at least three documents. */
export function looksLikeIndex(title: string | null, entries: readonly IndexRegisterEntry[]): boolean {
  return entries.length >= 3 && /index|table of contents|document register|documentation list/i.test(title ?? "index");
}
