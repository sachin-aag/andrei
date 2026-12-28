import type { DocumentType } from "@/db/schema";
import { isDocumentTypeEnabled, getCustomerPack } from "@/lib/customers/packs";
import { buildInvestigationReportDefinition } from "./investigation-report";
import { buildDesignVerificationDefinition } from "./design-verification";
import { buildGenericDocumentDefinition } from "./generic-document";
import { mechanicalDesignVerificationDefinition } from "./mechanical-design-verification";
import { qualityRiskAssessmentDefinition } from "./quality-risk-assessment";
import { equipmentLifecycleReportDefinition } from "./equipment-lifecycle-report";
import { vendorQualificationDefinition } from "./vendor-qualification";
import { failureInvestigationReportDefinition } from "./failure-investigation-report";
import { qualificationSummaryReportDefinition } from "./qualification-summary-report";
import { cleaningVerificationProtocolDefinition } from "./cleaning-verification-protocol";
import { buildBiocompatibilityAssessmentDefinition } from "./biocompatibility-assessment";
import { isCvpPersistableSectionKey } from "./cvp/sections";
import { demoTiptapWorkspaceSections } from "@/lib/document-templates/tiptap-sections";
import type {
  CriterionDefinition,
  DocumentTypeDefinition,
  SectionDefinition,
} from "./types";
import {
  evaluableSections,
  getSectionDefinition,
  isValidSectionForType,
  seedableSections,
  wordImportFor,
  workspaceSections,
} from "./types";

export function getDocumentType(type: DocumentType): DocumentTypeDefinition {
  switch (type) {
    case "investigation_report":
      return buildInvestigationReportDefinition();
    case "design_verification":
      return buildDesignVerificationDefinition();
    case "mechanical_design_verification":
      return mechanicalDesignVerificationDefinition;
    case "generic_document":
      return buildGenericDocumentDefinition();
    case "quality_risk_assessment":
      return qualityRiskAssessmentDefinition;
    case "equipment_lifecycle_report":
      return equipmentLifecycleReportDefinition;
    case "vendor_qualification":
      return vendorQualificationDefinition;
    case "failure_investigation_report":
      return failureInvestigationReportDefinition;
    case "qualification_summary_report":
      return qualificationSummaryReportDefinition;
    case "cleaning_verification_protocol":
      return cleaningVerificationProtocolDefinition;
    case "biocompatibility_assessment":
      return buildBiocompatibilityAssessmentDefinition();
    default: {
      const exhaustive: never = type;
      throw new Error(`Unknown document type: ${exhaustive}`);
    }
  }
}

export function resolveDocumentType(
  type: DocumentType | null | undefined
): DocumentType {
  if (
    type === "investigation_report" ||
    type === "design_verification" ||
    type === "mechanical_design_verification" ||
    type === "generic_document" ||
    type === "quality_risk_assessment" ||
    type === "equipment_lifecycle_report" ||
    type === "vendor_qualification" ||
    type === "failure_investigation_report" ||
    type === "qualification_summary_report" ||
    type === "cleaning_verification_protocol" ||
    type === "biocompatibility_assessment"
  ) {
    return type;
  }
  return "investigation_report";
}

/**
 * Word upload at create time. Investigation import stays pack-gated.
 * Generic-body and cleaning-verification-protocol import are available
 * whenever the type is enabled.
 */
export function isWordImportAvailable(
  type: DocumentType,
  pack: ReturnType<typeof getCustomerPack> = getCustomerPack()
): boolean {
  if (!isDocumentTypeEnabled(type, pack)) return false;
  const kind = wordImportFor(getDocumentType(type)).kind;
  switch (kind) {
    case "none":
      return false;
    case "investigation":
      return pack.wordImportEnabled;
    case "generic_body":
    case "cleaning_verification_protocol":
      return true;
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

export function listDocumentTypes(): DocumentTypeDefinition[] {
  return getCustomerPack().enabledDocumentTypes.map((type) =>
    getDocumentType(type)
  );
}

export function getCriteria(
  documentType: DocumentType,
  section: string
): CriterionDefinition[] {
  return getDocumentType(documentType).criteriaBySection[section] ?? [];
}

export function getCriteriaForDocument(
  documentType: DocumentType
): Record<string, CriterionDefinition[]> {
  return getDocumentType(documentType).criteriaBySection;
}

export function getEvaluatableSections(
  documentType: DocumentType
): SectionDefinition[] {
  return evaluableSections(getDocumentType(documentType));
}

export function getSeedableSections(
  documentType: DocumentType
): SectionDefinition[] {
  return seedableSections(getDocumentType(documentType));
}

export function getWorkspaceSections(
  documentType: DocumentType,
  opts?: {
    metadata?: Record<string, unknown> | null;
    liveSectionKeys?: readonly string[];
  }
): SectionDefinition[] {
  const def = getDocumentType(documentType);
  if (documentType === "generic_document") {
    const specs = demoTiptapWorkspaceSections(
      opts?.metadata,
      opts?.liveSectionKeys
    );
    if (specs) {
      return specs.flatMap((spec) => {
        const found = getSectionDefinition(def, spec.key);
        return found ? [found] : [];
      });
    }
  }
  return workspaceSections(def);
}

export function isValidSection(
  documentType: DocumentType | null | undefined,
  section: string
): boolean {
  const type = resolveDocumentType(documentType);
  if (
    type === "cleaning_verification_protocol" &&
    isCvpPersistableSectionKey(section)
  ) {
    return true;
  }
  return isValidSectionForType(getDocumentType(type), section);
}

export function resolveSection(
  documentType: DocumentType,
  section: string
): SectionDefinition | undefined {
  return getSectionDefinition(getDocumentType(documentType), section);
}

export function mergeSectionForType(
  documentType: DocumentType,
  section: string,
  raw: unknown
): unknown {
  return getDocumentType(documentType).mergeSection(section, raw);
}

export function buildEvaluationSystemPromptForType(
  documentType: DocumentType,
  section: string
): string {
  const def = getDocumentType(documentType);
  const addition = def.prompts.perSection[section];
  if (!addition?.trim()) return def.prompts.base;
  return `${def.prompts.base}\n\n${addition}`;
}

export function documentTypeShortLabel(type: DocumentType): string {
  return getDocumentType(type).label.replace(/ report$/i, "");
}

/**
 * Numbered `[n]` markers + trailing Citations: list. This is the only
 * citation style — every pack and document type uses it.
 */
export function citationsAtEndOfSectionFor(
  documentType?: DocumentType | null
): boolean {
  void documentType;
  return true;
}

export function engineerReportsSubtitle(
  types: readonly { label: string }[] = listDocumentTypes()
): string {
  const names = types.map((type) =>
    type.label.replace(/ report$/i, "").toLowerCase()
  );
  if (names.length === 0) return "Create and manage reports.";
  if (names.length === 1) return `Create and manage ${names[0]} reports.`;
  const head = names.slice(0, -1).join(", ");
  const last = names[names.length - 1];
  return `Create and manage ${head} and ${last} reports.`;
}

export { isDocumentTypeEnabled };

export type {
  CriterionDefinition,
  DocumentTypeDefinition,
  DocumentTypeChatConfig,
  DocumentChatExamplePrompts,
  SectionDefinition,
  EvaluationContext,
  EditorProfile,
  SuggestionApplyMode,
  WordImportCapability,
} from "./types";
export {
  seedableSections,
  evaluableSections,
  workspaceSections,
  isValidSectionForType,
  wordImportFor,
  workspacePresentationFor,
  evaluationCapabilityFor,
  suggestionApplyModeFor,
  editorProfileFor,
  preservesHeadingNodes,
  editorHeadingLevels,
} from "./types";
