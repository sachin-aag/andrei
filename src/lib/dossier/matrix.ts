import { catalogueWithApplicability, formatCatalogueRef, resolveCatalogueRef } from "@/lib/dossier/catalogue";
import type { ApplicabilityScope } from "@/lib/dossier/catalogue/scope-flags";
import type { Framework } from "@/lib/dossier/frameworks";

/**
 * Requirement × document matrix (P8). Rows are the Catalogue v1
 * requirements that apply to the scope; columns are the current documents.
 * A cell says the document is expected evidence for the requirement (it
 * fills one of the row's slots) and whether an open finding cites the
 * requirement on that document.
 */

export type MatrixDocument = { key: string; docNumber: string | null; title: string | null; slots: string[] };
export type MatrixFinding = { id: string; checkId: string; title: string; severity: string; state: string; docNumbers: string[]; catalogueRefs: string[] };

export type MatrixCell = { evidence: boolean; findings: { id: string; checkId: string; title: string; severity: string }[] };

export type MatrixRow = {
  id: string;
  framework: Framework;
  layer: string;
  sourceRef: string;
  requirement: string;
  expectedDocument: string;
  applicability: "applies" | "conditional";
  cells: MatrixCell[];
  /** No current document fills any of the row's slots. */
  noEvidence: boolean;
  /** Findings citing the requirement that are not tied to a column. */
  otherFindings: number;
};

export type DossierMatrix = { documents: MatrixDocument[]; rows: MatrixRow[]; layers: string[]; frameworks: Framework[] };

const OPEN = new Set(["open", "confirmed"]);

export function buildMatrix(scope: ApplicabilityScope, frameworks: readonly Framework[], documents: MatrixDocument[], findings: MatrixFinding[]): DossierMatrix {
  // Finding refs as written ("G-20.4.1(c)(vi), (q)") resolve to catalogue rows.
  const findingsByRow = new Map<string, MatrixFinding[]>();
  for (const finding of findings) {
    if (!OPEN.has(finding.state)) continue;
    const rowIds = new Set(
      finding.catalogueRefs
        .map((ref) => resolveCatalogueRef(ref))
        .filter((row) => row != null)
        .map((row) => formatCatalogueRef(row.framework, row.id))
    );
    for (const id of rowIds) findingsByRow.set(id, [...(findingsByRow.get(id) ?? []), finding]);
  }
  const rows: MatrixRow[] = catalogueWithApplicability(scope, frameworks)
    .filter((row) => row.applicabilityResult.status !== "not_applicable")
    .map((row) => {
      const rowFindings = findingsByRow.get(formatCatalogueRef(row.framework, row.id)) ?? [];
      const placed = new Set<string>();
      const cells = documents.map((doc) => {
        const onDoc = rowFindings.filter((f) => doc.docNumber && f.docNumbers.includes(doc.docNumber));
        onDoc.forEach((f) => placed.add(f.id));
        return {
          evidence: row.slots.some((slot) => doc.slots.includes(slot)),
          findings: onDoc.map((f) => ({ id: f.id, checkId: f.checkId, title: f.title, severity: f.severity })),
        };
      });
      return {
        id: row.id,
        framework: row.framework,
        layer: row.layer,
        sourceRef: row.sourceRef,
        requirement: row.requirement,
        expectedDocument: row.expectedDocument,
        applicability: row.applicabilityResult.status as "applies" | "conditional",
        cells,
        noEvidence: !cells.some((c) => c.evidence),
        otherFindings: rowFindings.filter((f) => !placed.has(f.id)).length,
      };
    });
  return { documents, rows, layers: [...new Set(rows.map((r) => r.layer))], frameworks: [...frameworks] };
}
