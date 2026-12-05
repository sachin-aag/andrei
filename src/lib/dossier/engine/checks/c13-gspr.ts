import { parseGsprRows, type GsprRow } from "@/lib/dossier/engine/extract/gspr";
import {
  docByNumber,
  docBySlot,
  docNumberPrefixes,
  documentReferences,
  finding,
  registerDoc,
} from "@/lib/dossier/engine/checks/helpers";
import { citeLine, docLabel, findLine, topLevelSectionNumbers } from "@/lib/dossier/engine/text";
import type { CheckContext, CheckDocument, FindingDraft } from "@/lib/dossier/engine/types";

/**
 * C-13: GSPR checklist pointers and N/A reasons (Annex II Section 4).
 *
 * Rule part: every cited document must exist in the dossier / index and
 * every cited section must exist in that document; an N/A row needs a
 * justification. The LLM part (does an N/A reason contradict the device
 * description?) lives in c13-na-reasons.ts.
 */
export function gsprDocument(ctx: CheckContext): CheckDocument | null {
  return docBySlot(ctx, "gspr_checklist");
}

export function checkGsprPointers(ctx: CheckContext, rows: GsprRow[], gspr: CheckDocument): FindingDraft[] {
  const findings: FindingDraft[] = [];
  const prefixes = docNumberPrefixes(ctx);
  const known = new Set(ctx.knownDocNumbers);
  const index = registerDoc(ctx);

  for (const row of rows) {
    if (row.applies !== "yes" && !row.justification) {
      findings.push(
        finding({
          checkId: "C-13",
          severity: "medium",
          kind: "na_without_reason",
          fieldType: "gspr_na_reason",
          subjectKey: `row:${row.key}`,
          title: `GSPR ${row.key} is marked N/A with no justification`,
          message: `Row ${row.id} of ${docLabel(gspr)} says the requirement does not apply but gives no justification. Annex II Section 4 asks for an explanation of why each non-applicable GSPR does not apply.`,
          referenceValue: null,
          citations: [citeLine(gspr, row.line, "deviation", { quote: row.cells.join(" | ") })],
          catalogueRefs: ["T-4(a)"],
        })
      );
    }

    const cellLines: { text: string; line: number | null }[] = [
      { text: row.evidence, line: row.evidenceLine },
      { text: row.justification, line: row.justificationLine },
    ];
    for (const cell of cellLines) {
      if (!cell.text) continue;
      for (const ref of documentReferences(cell.text, prefixes)) {
        const cellCitation = citeLine(gspr, cell.line ?? row.line, "deviation", { quote: cell.text });
        if (!known.has(ref.docNumber)) {
          const indexCitation = index ? citeLine(index, Math.max(0, findLine(index, "Doc ID")), "reference") : null;
          findings.push(
            finding({
              checkId: "C-13",
              severity: "high",
              kind: "inconsistent",
              fieldType: "gspr_evidence_document",
              subjectKey: `row:${row.key}:${ref.docNumber}`,
              title: `GSPR ${row.key} cites ${ref.docNumber}, which is not in the dossier`,
              message: `Row ${row.id} gives "${cell.text}" as evidence. No document ${ref.docNumber} was uploaded${index ? ` and the index ${docLabel(index)} does not list it` : ""}.`,
              referenceValue: null,
              citations: [cellCitation, ...(indexCitation ? [indexCitation] : [])],
              catalogueRefs: ["T-4(d)"],
            })
          );
          continue;
        }
        const cited = docByNumber(ctx, ref.docNumber);
        if (!cited || ref.sections.length === 0) continue;
        const present = topLevelSectionNumbers(cited);
        if (present.size === 0) continue;
        const missing = ref.sections.filter((section) => !present.has(section) && !present.has(section.split(".")[0]!));
        if (missing.length === 0) continue;
        const highest = [...present].filter((n) => !n.includes(".")).map(Number).sort((a, b) => a - b);
        findings.push(
          finding({
            checkId: "C-13",
            severity: "medium",
            kind: "inconsistent",
            fieldType: "gspr_evidence_section",
            subjectKey: `row:${row.key}:${ref.docNumber}`,
            title: `GSPR ${row.key} points to ${ref.docNumber} §${missing.join(", §")}, which does not exist`,
            message: `Row ${row.id} cites "${ref.text}". ${docLabel(cited)} has sections ${highest[0]}–${highest[highest.length - 1]}; there is no §${missing.join(" or §")}.`,
            referenceValue: null,
            citations: [cellCitation, citeLine(cited, 0, "reference")],
            catalogueRefs: ["T-4(d)"],
          })
        );
      }
    }
  }
  return findings;
}

export { parseGsprRows };
