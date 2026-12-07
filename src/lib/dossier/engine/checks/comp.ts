import { finding } from "@/lib/dossier/engine/checks/helpers";
import { citeLine, docLabel, documentLines } from "@/lib/dossier/engine/text";
import type { CheckContext, CheckRunResult, FindingDraft } from "@/lib/dossier/engine/types";

/**
 * COMP, rule part: unfinished content inside a document. Bracketed
 * "[to be completed]", "[TBD]", "[insert …]" text in a controlled document
 * means a required element is not there yet. Artwork placeholders on
 * labels ("LLLLLL", "YYYY-MM-DD") and signature fields on a draft DoC
 * ("[signature]") are expected and not flagged.
 */
const PLACEHOLDER =
  /\[(?:to be (?:completed|confirmed|determined|defined|added|provided)|tbd|tbc|todo|to do|insert|pending|xx+|\.\.\.|…)\b[^\]]*\]|\bTBD\b|\bTBC\b|\bTODO\b/i;

/** Slot → catalogue rows that require the content. */
const SLOT_ROWS: Record<string, string[]> = {
  eu_doc: ["LA-DoC"],
  per: ["PE-1.3.2", "T-6.2(a)"],
  scientific_validity: ["PE-1.2.1"],
  pep: ["PE-1.1"],
  ssp: ["LA-SSP"],
  ifu: ["T-2(b)"],
  pmpf: ["PE-B.5.2"],
  pms_plan: ["PM-1(a)"],
  gspr_checklist: ["T-4(a)"],
  device_description: ["T-1.1(a)"],
};

export function checkPlaceholders(ctx: CheckContext): FindingDraft[] {
  const findings: FindingDraft[] = [];
  for (const doc of ctx.documents) {
    const view = documentLines(doc);
    const bySection = new Map<string, number[]>();
    view.lines.forEach((line, index) => {
      if (!PLACEHOLDER.test(line)) return;
      const section = view.sectionAt(index);
      const key = section?.number ?? "0";
      bySection.set(key, [...(bySection.get(key) ?? []), index]);
    });
    for (const [sectionNumber, lines] of bySection) {
      const section = view.sectionAt(lines[0]!);
      const where = section ? `§${section.number} ${section.title}` : "the document";
      findings.push(
        finding({
          checkId: "COMP",
          severity: /scientific validity|clinical|performance/i.test(section?.title ?? "") ? "high" : "medium",
          kind: "incomplete",
          fieldType: "placeholder",
          subjectKey: `${doc.docNumber ?? doc.filename}:${sectionNumber}`,
          title: `${docLabel(doc)}: ${where} is not filled in`,
          message: `${where} still holds placeholder text (${lines.map((i) => `"${view.lines[i]}"`).join(", ")}). The content it stands for is missing from the document.`,
          referenceValue: null,
          citations: lines.map((i) => citeLine(doc, i, "deviation")),
          catalogueRefs: doc.slots.flatMap((slot) => SLOT_ROWS[slot] ?? []).slice(0, 3),
        })
      );
    }
  }
  return findings;
}

export function checkCompleteness(ctx: CheckContext): CheckRunResult {
  return { checkId: "COMP", findings: checkPlaceholders(ctx), skipped: null };
}
