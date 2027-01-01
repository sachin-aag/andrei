import { getEvaluatableSections } from "@/lib/document-types";
import type { DocumentType } from "@/db/schema";
import { fdaCriteriaForDocumentType } from "./fda-criteria";
import { runReportCriteriaCheck, reportCriteriaCheckId } from "./checks/report-criteria";
import { runFdaCheck, fdaCheckId } from "./checks/fda";
import { runCitationResolvesCheck, attachmentIndexFrom } from "./checks/citations-resolves";
import { runCitationSupportsCheck } from "./checks/citations-supports";
import { runUncitedFactsCheck } from "./checks/citations-uncited";
import { runExternalRefsCheck } from "./checks/citations-external";
import { runGrammarCheck, runTenseCheck } from "./checks/writing-llm";
import { runCrossReferencesCheck } from "./checks/writing-cross-refs";
import { runElrLabelledCellsCheck } from "./checks/elr-labelled-cells";
import { runElrNextPrqDueCheck } from "./checks/elr-next-prq-due";
import { runLabelledCellsCheck, hasStructuredTables } from "./checks/labelled-cells";
import type { ReviewCheckDefinition, ReviewCheckId } from "./types";

function always(): boolean {
  return true;
}

const STATIC_CHECKS: ReviewCheckDefinition[] = [
  {
    id: "citations.resolves",
    category: "citations",
    label: "Citation resolves",
    description: "Every [n] maps to a Citations list entry and a ready attachment page.",
    standardTag: "Citations",
    kind: "run",
    appliesTo: always,
    run: async (ctx) =>
      runCitationResolvesCheck(ctx, attachmentIndexFrom(ctx.attachmentPages)),
  },
  {
    id: "citations.supports_claim",
    category: "citations",
    label: "Citation supports claim",
    description:
      "The cited page contains the claim's facts and the same subject (not a neighbour vessel, URS, or equipment).",
    standardTag: "Citations",
    kind: "run",
    appliesTo: always,
    run: runCitationSupportsCheck,
  },
  {
    id: "citations.uncited_facts",
    category: "citations",
    label: "Uncited facts",
    description: "Hard facts (dates, IDs, numbers) that have no citation marker.",
    standardTag: "Citations",
    kind: "run",
    appliesTo: always,
    run: runUncitedFactsCheck,
  },
  {
    id: "citations.external_refs",
    category: "citations",
    label: "External references",
    description: "SOP, CFR, and ISO identifiers that are not in the vault.",
    standardTag: "Citations",
    kind: "run",
    appliesTo: always,
    run: runExternalRefsCheck,
  },
  {
    id: "writing.grammar",
    category: "writing",
    label: "Grammar & spelling",
    description: "Grammar and spelling polish that does not change meaning.",
    standardTag: "Style",
    kind: "run",
    appliesTo: always,
    run: runGrammarCheck,
  },
  {
    id: "writing.cross_references",
    category: "writing",
    label: "Cross-references",
    description: "Table N and Section N mentions that do not resolve.",
    standardTag: "Style",
    kind: "run",
    appliesTo: always,
    run: runCrossReferencesCheck,
  },
  {
    id: "writing.tense",
    category: "writing",
    label: "Tense & voice",
    description: "Executed work should stay in past tense with consistent voice.",
    standardTag: "Style",
    kind: "run",
    appliesTo: always,
    run: runTenseCheck,
  },
  {
    id: "report.labelled_cells",
    category: "report",
    label: "Labelled cells",
    description:
      "When a cited page has more than one date, the saved value must match the cell label. Derived next-due is not cited to a page that does not print it.",
    standardTag: "Report",
    kind: "run",
    appliesTo: hasStructuredTables,
    run: runLabelledCellsCheck,
  },
];

export function checksForDocumentType(
  documentType: DocumentType
): ReviewCheckDefinition[] {
  const checks: ReviewCheckDefinition[] = [];
  const evaluatable = getEvaluatableSections(documentType);
  for (const section of evaluatable) {
    const sectionKey = section.key;
    checks.push({
      id: reportCriteriaCheckId(sectionKey),
      category: "report",
      label: `${section.label} criteria`,
      description: `Traffic-light quality criteria for ${section.label}.`,
      standardTag: "Report",
      kind: "run",
      appliesTo: (type) =>
        getEvaluatableSections(type).some((row) => row.key === sectionKey),
      run: (ctx) => runReportCriteriaCheck(ctx, sectionKey),
    });
  }

  for (const criterion of fdaCriteriaForDocumentType(documentType)) {
    checks.push({
      id: fdaCheckId(criterion.key),
      category: "fda",
      label: criterion.label,
      description: criterion.description,
      standardTag: "FDA",
      kind: "run",
      appliesTo: (type) =>
        fdaCriteriaForDocumentType(type).some((row) => row.key === criterion.key),
      run: (ctx) => runFdaCheck(ctx, criterion),
    });
  }

  checks.push(...STATIC_CHECKS);
  if (documentType === "equipment_lifecycle_report") {
    checks.push(
      {
        id: "report.elr.labelled_cells",
        category: "report",
        label: "Labelled cells",
        description:
          "When a cited page has more than one date, the saved value must match the cell label. Derived next-due is not cited to a page that does not print it. Invented dates are flagged.",
        standardTag: "Report",
        kind: "run",
        appliesTo: (type) => type === "equipment_lifecycle_report",
        run: runElrLabelledCellsCheck,
      },
      {
        id: "report.elr.next_prq_due",
        category: "report",
        label: "Next PRQ due agrees",
        description:
          "Title-page next PRQ due, the PRQ row Next Due Date, and the qualification assessment name the same calendar day.",
        standardTag: "Report",
        kind: "run",
        appliesTo: (type) => type === "equipment_lifecycle_report",
        run: runElrNextPrqDueCheck,
      }
    );
  }
  return checks.filter((check) => check.appliesTo(documentType));
}

export function checkById(
  documentType: DocumentType,
  checkId: string
): ReviewCheckDefinition | undefined {
  return checksForDocumentType(documentType).find((check) => check.id === checkId);
}

export function isKnownCheckId(
  documentType: DocumentType,
  checkId: string
): checkId is ReviewCheckId {
  return checkById(documentType, checkId) != null;
}
