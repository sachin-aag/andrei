import type { ComponentType } from "react";
import type { CriterionStatus, DocumentType, SectionType } from "@/db/schema";
import type { ReportRecord } from "@/types/report";

export type EvaluationContext = {
  section: SectionType;
  content: unknown;
  /** Content of sections listed in criterion.dependsOn, keyed by section. */
  dependencies: Record<string, unknown>;
  report: ReportRecord;
};

export type CriterionDefinition = {
  key: string;
  label: string;
  description: string;
  kind: "llm" | "deterministic";
  /** Other section keys whose content this criterion reads. */
  dependsOn?: string[];
  /** Required when kind is "deterministic". */
  check?: (ctx: EvaluationContext) => {
    status: CriterionStatus;
    reasoning: string;
  };
};

export type SectionDefinition = {
  key: SectionType;
  label: string;
  order: number;
  editable: boolean;
  evaluable: boolean;
  /**
   * Virtual sections (e.g. DV cover page) live in reports.metadata — they are
   * not seeded into report_sections and have no comments / version rows.
   */
  virtual?: boolean;
  /**
   * Persistable section that is not part of the type's default workspace.
   * Demo gallery TipTap templates attach these keys only when the report
   * was created from that template. Default true.
   */
  workspace?: boolean;
  emptyContent: unknown;
};

export type DocumentTypePrompts = {
  base: string;
  perSection: Record<string, string>;
  promptVersion: string;
};

/** Empty-state Document-chat chips. Ask vs Agent; never DMAIC-hardcoded. */
export type DocumentChatExamplePrompts = {
  readonly plan: readonly string[];
  readonly agent: readonly string[];
};

/** Chat drafting guidance owned by each document type. */
export type DocumentTypeChatConfig = {
  /** Opening persona paragraphs for the chat system prompt. */
  persona: string;
  /** Editable section keys in drafting-priority order (highest signal first). */
  draftOrder: readonly SectionType[];
  /**
   * Empty-state composer chips for Document chat. Name this type's sections
   * (Purpose & Scope, FMEA, …), not investigation DMAIC unless this is IR.
   */
  examplePrompts: DocumentChatExamplePrompts;
  /** Section keyword patterns for scope-intent detection. */
  sectionIntentPatterns: ReadonlyArray<
    readonly [SectionType, readonly RegExp[]]
  >;
  /**
   * Open-set work products: missing a member is a failure (traceability /
   * results matrices). Omit or leave empty when the type has none — including
   * one-locus tables such as test equipment. Chat retrieval uses this list
   * instead of matching verbs like "draft" or "complete".
   */
  inventorySections?: readonly SectionType[];
  /**
   * Optional document-type drafting rules appended to the chat system prompt
   * (e.g. fixed table column schemas for matrix sections).
   */
  draftingGuidance?: string;
  /**
   * Title-page identity from `reports.metadata` for the chat context map.
   * Unset fields must still be listed so the model does not invent them from
   * the first attachment hit. Omit when the type has no identity block.
   */
  contextIdentity?: (
    metadata: Record<string, unknown> | null | undefined
  ) => readonly string[];
  /**
   * Cover/header identity the assistant may fill with `draft_identity`.
   * Lives on `reports.documentNo` / `reports.date` / `reports.metadata`,
   * not in a `report_sections` row. Omit when the type has no identity form.
   */
  identityFields?: readonly ChatIdentityField[];
  /** Composer / remaining-section label for the identity block. */
  identityLabel?: string;
};

export type ChatIdentityStorage = "metadata" | "documentNo" | "date";

/** One scalar on the cover/header form the assistant can write. */
export type ChatIdentityField = {
  key: string;
  label: string;
  storage: ChatIdentityStorage;
  /** Required when `storage` is `metadata`. Defaults to `key`. */
  metadataKey?: string;
  /** Extra metadata key kept in step (FIR source document / date). */
  alsoMetadataKey?: string;
  /** Remaining-section treats the identity block as empty while any required field is blank. */
  required?: boolean;
  /**
   * Restore a printed unit from cited quotes when the model writes a bare
   * number (QSR Capacity / Size: `8000` → `8000 L`, then 3xper `8k L`).
   * No conversion to kilolitres (8000 ≠ 8 KL).
   */
  keepUnits?: boolean;
};

export type DocxTemplateData = Record<string, unknown>;

export type WordImportCapability =
  | { kind: "none" }
  | { kind: "investigation" }
  | { kind: "generic_body" }
  | { kind: "cleaning_verification_protocol" };

export type WorkspacePresentation =
  | { kind: "sections" }
  | { kind: "continuous_document"; outline: boolean };

export type EvaluationCapability = { kind: "criteria" } | { kind: "none" };

export type SuggestionApplyMode = "final" | "tracked_change";

export type EditorProfile =
  | "report_section"
  | "generic_document"
  /** Section editors with H2–H4 (CVP 15.N / 15.N.M / 15.N.M.P). */
  | "report_headings";

export type DocumentTypeDefinition = {
  key: DocumentType;
  label: string;
  /** Singular noun for UI copy ("deviation", "design verification"). */
  documentNoun: string;
  /** Label for the document number field. */
  documentNoLabel: string;
  /** Placeholder shown in the create dialog. */
  documentNoPlaceholder?: string;
  /**
   * Word .docx upload at create time. Investigation import is still gated by
   * the customer pack `wordImportEnabled` flag. Generic-body and cleaning
   * verification protocol import are type-owned and available whenever the
   * type is enabled.
   */
  wordImport?: WordImportCapability;
  workspacePresentation?: WorkspacePresentation;
  evaluation?: EvaluationCapability;
  /** How accepting an AI suggestion is persisted. Default `final`. */
  suggestionApplyMode?: SuggestionApplyMode;
  /**
   * TipTap schema/toolbar profile. Default `report_section` (no heading
   * nodes). `report_headings` keeps H2–H4 in section fields (CVP 15.N.M).
   */
  editorProfile?: EditorProfile;
  /**
   * Numbered `[n]` markers at the claim, with `[filename, p. N]` parked
   * under a trailing Citations: heading. On for every pack and document
   * type via `citationsAtEndOfSectionFor`.
   */
  citationsAtEndOfSection?: boolean;
  sections: SectionDefinition[];
  criteriaBySection: Record<string, CriterionDefinition[]>;
  prompts: DocumentTypePrompts;
  chat: DocumentTypeChatConfig;
  suggestTargetFieldPatterns: Record<string, readonly string[]>;
  richFieldPaths: Record<string, readonly string[]>;
  mergeSection: (key: string, raw: unknown) => unknown;
  export: {
    templatePath: string;
    buildTemplateData: (args: {
      report: ReportRecord;
      sections: Array<{ section: string; content: unknown }>;
      ctx: unknown;
      comments: unknown[];
    }) => DocxTemplateData;
  };
  submitValidation?: (args: {
    report: ReportRecord;
    sections: Array<{ section: string; content: unknown }>;
  }) => { ok: true } | { ok: false; message: string };
  /** Default metadata jsonb for a newly created report of this type. */
  defaultMetadata: Record<string, unknown>;
  /** Optional editor component registry key → dynamic import. */
  editors?: Record<string, ComponentType>;
};

export function sectionKeys(def: DocumentTypeDefinition): string[] {
  return def.sections.map((s) => s.key);
}

export function seedableSections(def: DocumentTypeDefinition): SectionDefinition[] {
  return def.sections.filter((s) => !s.virtual && s.workspace !== false);
}

export function evaluableSections(def: DocumentTypeDefinition): SectionDefinition[] {
  return def.sections.filter((s) => s.evaluable);
}

export function workspaceSections(def: DocumentTypeDefinition): SectionDefinition[] {
  return def.sections
    .filter((s) => !s.virtual && s.workspace !== false)
    .toSorted((a, b) => a.order - b.order);
}

export function getSectionDefinition(
  def: DocumentTypeDefinition,
  section: string
): SectionDefinition | undefined {
  return def.sections.find((s) => s.key === section);
}

export function isValidSectionForType(
  def: DocumentTypeDefinition,
  section: string
): boolean {
  return def.sections.some((s) => s.key === section);
}

export function wordImportFor(def: DocumentTypeDefinition): WordImportCapability {
  if (def.wordImport) return def.wordImport;
  return def.key === "investigation_report"
    ? { kind: "investigation" }
    : { kind: "none" };
}

export function workspacePresentationFor(
  def: DocumentTypeDefinition
): WorkspacePresentation {
  return def.workspacePresentation ?? { kind: "sections" };
}

export function evaluationCapabilityFor(
  def: DocumentTypeDefinition
): EvaluationCapability {
  if (def.evaluation) return def.evaluation;
  return evaluableSections(def).length > 0 ? { kind: "criteria" } : { kind: "none" };
}

export function suggestionApplyModeFor(
  def: DocumentTypeDefinition
): SuggestionApplyMode {
  return def.suggestionApplyMode ?? "final";
}

export function editorProfileFor(def: DocumentTypeDefinition): EditorProfile {
  return def.editorProfile ?? "report_section";
}

/** Heading nodes survive merge / chat apply (generic body and CVP 15.N.M). */
export function preservesHeadingNodes(def: DocumentTypeDefinition): boolean {
  return (
    def.editorProfile === "generic_document" ||
    def.editorProfile === "report_headings"
  );
}

export function editorHeadingLevels(
  def: DocumentTypeDefinition
): readonly (1 | 2 | 3 | 4)[] | false {
  switch (def.editorProfile) {
    case "generic_document":
      return [1, 2, 3];
    case "report_headings":
      return [2, 3, 4];
    case "report_section":
    case undefined:
      return false;
    default: {
      const exhaustive: never = def.editorProfile;
      return exhaustive;
    }
  }
}
