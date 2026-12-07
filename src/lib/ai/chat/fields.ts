import type { JSONContent } from "@tiptap/core";
import { documentTypeEnum, type DocumentType, type SectionType } from "@/db/schema";
import { displaySectionLabel } from "@/types/sections";
import {
  SUGGEST_TARGET_FIELD_PATTERNS,
  expandIndexedFieldPaths,
  isRichTargetField,
} from "@/lib/ai/suggest-target-fields";
import { getDocumentType, getWorkspaceSections, resolveSection } from "@/lib/document-types";
import { cvpEquipmentSamplingSeed } from "@/lib/document-types/cvp/sections";
import { normalizeCvpEquipmentSamplingContent } from "@/lib/document-types/cvp/equipment-sampling";
import {
  cvpEquipmentItemIndex,
  cvpEquipmentItemIndexFromMentionId,
  cvpEquipmentItemMentionId,
} from "@/lib/document-types/cvp/equipment-item-path";
import { getRichFieldValue } from "@/lib/suggestions/rich-field-value";
import { getPlainTextFieldValue } from "@/lib/suggestions/plain-text-field-value";
import { flattenForAnchor } from "@/lib/suggestions/locator";
import { renderStructuredFieldView } from "@/lib/ai/suggestion-section-context";
import { summarizeTablesInDoc } from "@/lib/suggestions/table-operation";
import {
  countImagesInDoc,
  flattenDocForChat,
  type SectionInlineImage,
} from "@/lib/ai/chat/section-images";
import { elrPlanRequiredFields } from "@/lib/document-types/elr/plan-complete";
import {
  CHAT_IDENTITY_SECTION,
  chatIdentityLabel,
  hasChatIdentity,
  isChatIdentitySection,
} from "@/lib/ai/chat/identity";

/** Sections the drafting chat can read + edit (type-owned, not DMAIC-only). */
export function chatEditableSections(
  documentType: DocumentType = "investigation_report",
  opts?: {
    metadata?: Record<string, unknown> | null;
    liveSectionKeys?: readonly string[];
  }
): readonly SectionType[] {
  if (documentType === "generic_document") {
    return getWorkspaceSections(documentType, opts)
      .filter((s) => s.editable)
      .map((s) => s.key);
  }
  return getDocumentType(documentType)
    .sections.filter((s) => s.editable && !s.virtual)
    .map((s) => s.key);
}

/** `all` = no section filter; otherwise focus plan/edits on one tagged section. */
export type ChatSectionScope = SectionType | "all";

export const CHAT_SECTION_SCOPE_ALL = "all" as const;

export type ChatSectionOpts = {
  metadata?: Record<string, unknown> | null;
  liveSectionKeys?: readonly string[];
};

export function isChatEditableSection(
  value: string,
  documentType: DocumentType = "investigation_report",
  opts?: ChatSectionOpts
): value is SectionType {
  return (chatEditableSections(documentType, opts) as readonly string[]).includes(
    value
  );
}

/** Body sections plus the synthetic cover/header identity block. */
export function isChatMentionableSection(
  value: string,
  documentType: DocumentType = "investigation_report",
  opts?: ChatSectionOpts
): boolean {
  if (cvpEquipmentItemIndexFromMentionId(value) != null) {
    return documentType === "cleaning_verification_protocol";
  }
  return (
    isChatEditableSection(value, documentType, opts) ||
    (isChatIdentitySection(value) && hasChatIdentity(documentType))
  );
}

export type ChatMentionableSectionCandidate = {
  id: string;
  label: string;
  keywords?: string;
};

/** Composer @ menu: identity first when the type has a cover/header form. */
export function chatMentionableSectionCandidates(
  documentType: DocumentType = "investigation_report",
  opts?: ChatSectionOpts & { equipmentItems?: ReadonlyArray<{ label: string }> }
): ChatMentionableSectionCandidate[] {
  const items: ChatMentionableSectionCandidate[] = [];
  if (hasChatIdentity(documentType)) {
    items.push({
      id: CHAT_IDENTITY_SECTION,
      label: chatIdentityLabel(documentType),
    });
  }
  for (const section of chatEditableSections(documentType, opts)) {
    if (section === "cvp_equipment_sampling") {
      const live = opts?.equipmentItems;
      const boxes =
        live && live.length > 0
          ? live
          : [{ label: "15.1 Equipment name (Equipment No.)" }];
      for (const [index, child] of boxes.entries()) {
        items.push({
          id: cvpEquipmentItemMentionId(index),
          label: child.label,
          keywords: "equipment sampling",
        });
      }
      continue;
    }
    items.push({ id: section, label: sectionLabel(section) });
  }
  return items;
}

/** Sections included in prompt/tools for the current focus. */
export function chatSectionsInScope(
  scope: ChatSectionScope,
  documentType: DocumentType = "investigation_report",
  opts?: ChatSectionOpts
): readonly SectionType[] {
  return scope === CHAT_SECTION_SCOPE_ALL
    ? chatEditableSections(documentType, opts)
    : [scope];
}

export type ChatFieldKind = "rich" | "plain";

export type ChatTargetField = {
  /** In-section dot path, e.g. `narrative`, `rootCause.narrative`, `sixM.man`. */
  targetField: string;
  kind: ChatFieldKind;
};

/** Editable target fields for a section (the authoritative suggestion field set). */
export function chatTargetFields(
  section: SectionType,
  content?: unknown
): ChatTargetField[] {
  const patterns = SUGGEST_TARGET_FIELD_PATTERNS[section] ?? [];
  return expandIndexedFieldPaths(patterns, content).map((targetField) => ({
    targetField,
    kind: isRichTargetField(section, targetField) ? "rich" : "plain",
  }));
}

/** Primary draftable field per section — used for summaries + stub drafting. */
export function primaryFieldForSection(section: SectionType): string {
  switch (section) {
    case "analyze":
      return "rootCause.narrative";
    case "control":
      return "preventiveActions";
    case "traceability":
    case "test_results":
    case "test_equipment":
    case "qra_team":
    case "qra_risk_identification":
    case "qra_fmea":
    case "qra_mitigation":
    case "qra_residual_risk":
    case "qra_revision_history":
      return "table";
    case "testers_dates":
      return "testers";
    case "results_and_discussions":
      return "table";
    case "cvp_equipment_sampling":
      return "items.0";
    default:
      if (
        section === "vq_section_g" ||
        section === "vq_section_h" ||
        section === "vq_section_i" ||
        section === "vq_section_j" ||
        section === "vq_section_n" ||
        section === "vq_section_a"
      ) {
        return "table";
      }
      if (section === "vq_cover") return "answers.cover_manufacturer";
      return "narrative";
  }
}

/**
 * Current plain-text value of an in-section field.
 * Rich fields use the canonical anchor string (same as locate/apply).
 */
export function sectionFieldPlainText(
  sectionContent: Record<string, unknown>,
  section: SectionType,
  targetField: string
): string {
  if (isRichTargetField(section, targetField)) {
    return flattenForAnchor(getRichFieldValue(sectionContent, targetField)).text;
  }
  return getPlainTextFieldValue(sectionContent, targetField);
}

/** Count inline images across all rich editable fields in a section. */
export function countSectionInlineImages(
  sectionContent: Record<string, unknown>,
  section: SectionType
): number {
  let total = 0;
  for (const field of chatTargetFields(section, sectionContent)) {
    if (field.kind !== "rich") continue;
    total += countImagesInDoc(getRichFieldValue(sectionContent, field.targetField));
  }
  return total;
}

/** Below this character count (and no images) a field is "partial", not empty. */
export const SECTION_PARTIAL_CHAR_LIMIT = 120;

export type FieldFillState = "empty" | "partial" | "filled";
export type SectionFillState = FieldFillState;

function fieldImageCount(
  content: Record<string, unknown>,
  section: SectionType,
  targetField: string
): number {
  if (!isRichTargetField(section, targetField)) return 0;
  return countImagesInDoc(getRichFieldValue(content, targetField));
}

/** Live tables in one rich field (headers from the section, not the pack recipe). */
export function listFieldTables(
  content: Record<string, unknown> | undefined,
  section: SectionType,
  targetField: string
): Array<{ tableIndex: number; headers: string[]; dataRowCount: number }> {
  if (!isRichTargetField(section, targetField)) return [];
  return summarizeTablesInDoc(getRichFieldValue(content ?? {}, targetField)).map(
    ({ tableIndex, headers, dataRowCount }) => ({
      tableIndex,
      headers,
      dataRowCount,
    })
  );
}

/** True when any editable rich field in the section already has a table. */
export function sectionHasTable(
  content: Record<string, unknown> | undefined,
  section: SectionType
): boolean {
  return chatTargetFields(section, content).some(
    (field) => listFieldTables(content, section, field.targetField).length > 0
  );
}

function isBlankTableCellText(text: string): boolean {
  return text === "(empty)" || text.trim() === "";
}

/** First-column URS-N (or URS-34a) on an RTM is a row key, not drafted text. */
const URS_ID_SCAFFOLD_RE = /^URS-\d+[a-z]?$/i;

function isUrsIdScaffoldCell(
  cell: { col: number; text: string },
  headers: readonly string[]
): boolean {
  if (cell.col !== 0) return false;
  if (!/^urs id$/i.test((headers[0] ?? "").trim())) return false;
  return URS_ID_SCAFFOLD_RE.test(normalizeScaffoldCellText(cell.text));
}

function isElrTrendsRecapScaffold(doc: JSONContent): boolean {
  const tables = summarizeTablesInDoc(doc);
  if (tables.length === 0) return false;
  if (countImagesInDoc(doc) > 0) return false;
  if (docHasNonTableContent(doc)) return false;
  for (const table of tables) {
    const headers = table.headers.map((header) => header.trim().toLowerCase());
    const sectionIdx = headers.findIndex((header) => header === "section");
    const summaryIdx = headers.findIndex((header) => header === "summary");
    if (sectionIdx < 0 || summaryIdx < 0) return false;
    const dataCells = table.cells.filter((cell) => cell.row > 0);
    if (dataCells.length === 0) return false;
    for (const cell of dataCells) {
      if (cell.col === 0 || cell.col === sectionIdx) continue;
      if (!isBlankTableCellText(cell.text)) return false;
    }
  }
  return true;
}

function docHasNonTableContent(doc: JSONContent): boolean {
  return normalizedNonTableProse(doc).length > 0;
}

function nodePlainText(node: JSONContent): string {
  if (node.type === "text") return node.text ?? "";
  return (node.content ?? []).map((child) => nodePlainText(child)).join(" ");
}

/** Visible prose outside tables, collapsed for seed comparison. */
function normalizedNonTableProse(doc: JSONContent): string {
  return (doc.content ?? [])
    .filter((node) => node.type !== "table")
    .map((node) => nodePlainText(node).replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

function normalizedAnchorText(doc: JSONContent): string {
  return flattenForAnchor(doc).text.replace(/\s+/g, " ").trim();
}

function emptyContentForSection(
  section: SectionType
): Record<string, unknown> | undefined {
  for (const type of documentTypeEnum.enumValues) {
    const found = resolveSection(type, section);
    if (!found) continue;
    const empty = found.emptyContent;
    if (empty && typeof empty === "object" && !Array.isArray(empty)) {
      return empty as Record<string, unknown>;
    }
  }
  return undefined;
}

export function seedFieldDoc(
  section: SectionType,
  targetField: string
): JSONContent | undefined {
  if (!isRichTargetField(section, targetField)) return undefined;
  if (section === "cvp_equipment_sampling") {
    const index = cvpEquipmentItemIndex(targetField);
    if (index != null) {
      const items = Array.from({ length: index + 1 }, (_, i) =>
        cvpEquipmentSamplingSeed(i + 1)
      );
      return normalizeCvpEquipmentSamplingContent({ items }).items[index];
    }
  }
  const empty = emptyContentForSection(section);
  if (!empty) return undefined;
  return getRichFieldValue(empty, targetField);
}

function normalizeScaffoldCellText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function cellMatchesSeedText(
  cell: { row: number; col: number; text: string },
  seedCells: ReadonlyArray<{ row: number; col: number; text: string }>
): boolean {
  const seedCell = seedCells.find(
    (candidate) => candidate.row === cell.row && candidate.col === cell.col
  );
  if (!seedCell) return false;
  return (
    normalizeScaffoldCellText(cell.text) ===
    normalizeScaffoldCellText(seedCell.text)
  );
}

/**
 * Seeded tables whose cells are blank or unchanged from the template are
 * empty shells — not partial drafts. Surrounding prose is allowed when it
 * matches the seed (QSR 6.1 “Auxiliary Equipment:” between two volume
 * tables). Extra engineer sentences are not. `sectionHasTable` still sees
 * them so `tableSchemaReadStep` copies live headers before `edit_table`.
 */
export function isEmptyTableScaffoldDoc(
  doc: JSONContent,
  seedDoc?: JSONContent | null
): boolean {
  const tables = summarizeTablesInDoc(doc);
  if (tables.length === 0) return false;
  if (countImagesInDoc(doc) > 0) return false;
  const seedProse = seedDoc ? normalizedNonTableProse(seedDoc) : "";
  const liveProse = normalizedNonTableProse(doc);
  if (liveProse !== seedProse && liveProse.length > 0) return false;
  const seedTables = seedDoc ? summarizeTablesInDoc(seedDoc) : [];
  for (const table of tables) {
    const seedTable = seedTables[table.tableIndex];
    for (const cell of table.cells) {
      if (cell.row === 0) continue;
      if (isBlankTableCellText(cell.text)) continue;
      if (isUrsIdScaffoldCell(cell, table.headers)) continue;
      if (seedTable && cellMatchesSeedText(cell, seedTable.cells)) continue;
      return false;
    }
  }
  return true;
}

/**
 * Short seed-only narratives and unchanged table scaffolds (QSR 6.3 Other
 * Details Parameter / Details rows) are empty. A canned
 * paragraph that is the intended default (QSR 1.2 Scope) stays filled.
 */
function isUnchangedSeedNarrative(
  doc: JSONContent,
  seedDoc?: JSONContent | null
): boolean {
  if (!seedDoc) return false;
  if (countImagesInDoc(doc) > 0) return false;
  if (summarizeTablesInDoc(doc).length > 0) return false;
  if (summarizeTablesInDoc(seedDoc).length > 0) return false;
  const live = normalizedAnchorText(doc);
  const seed = normalizedAnchorText(seedDoc);
  if (!seed || live !== seed) return false;
  return seed.length < SECTION_PARTIAL_CHAR_LIMIT;
}

export function fieldFillState(
  content: Record<string, unknown> | undefined,
  section: SectionType,
  targetField: string
): FieldFillState {
  const record = content ?? {};
  if (isRichTargetField(section, targetField)) {
    const doc = getRichFieldValue(record, targetField);
    const seed = seedFieldDoc(section, targetField);
    const scaffoldEmpty = (candidate: JSONContent) =>
      isEmptyTableScaffoldDoc(candidate, seed) ||
      isUnchangedSeedNarrative(candidate, seed);
    if (scaffoldEmpty(doc)) {
      return "empty";
    }
    if (
      section === "cvp_equipment_sampling" &&
      cvpEquipmentItemIndex(targetField) != null
    ) {
      const index = cvpEquipmentItemIndex(targetField)!;
      const upgraded = normalizeCvpEquipmentSamplingContent(record).items[index];
      if (upgraded && scaffoldEmpty(upgraded)) {
        return "empty";
      }
    }
    if (
      section === "elr_system_trends" &&
      targetField === "table" &&
      isElrTrendsRecapScaffold(doc)
    ) {
      return "empty";
    }
  }
  const text = sectionFieldPlainText(record, section, targetField);
  const charCount = text.replace(/\s+/g, " ").trim().length;
  const imageCount = fieldImageCount(record, section, targetField);
  if (charCount === 0 && imageCount === 0) return "empty";
  if (charCount < SECTION_PARTIAL_CHAR_LIMIT && imageCount === 0) {
    return "partial";
  }
  return "filled";
}

/**
 * MJ ELR: a populated evidence table is not "filled" until the assessment
 * states a count (and trend / overallGrade / recommendation siblings exist).
 * Investigation and DV section keys never match `elrPlanRequiredFields`.
 */
function capElrSectionFillState(
  content: Record<string, unknown> | undefined,
  section: SectionType,
  aggregated: SectionFillState
): SectionFillState {
  if (aggregated === "empty") return aggregated;
  const required = elrPlanRequiredFields(section);
  if (!required) return aggregated;
  const record = content ?? {};
  const hasRows = listFieldTables(record, section, "table").some(
    (table) => table.dataRowCount > 0
  );
  if (hasRows && required.includes("narrative") && section !== "elr_system_trends") {
    const narrative = sectionFieldPlainText(record, section, "narrative");
    if (!/\d/.test(narrative)) return "partial";
  }
  for (const field of required) {
    if (field === "narrative" && !hasRows) continue;
    if (fieldFillState(record, section, field) === "empty") return "partial";
  }
  return aggregated;
}

/**
 * Aggregate of per-field fill state. Empty only when every editable field is
 * empty — a populated table is not hidden behind an empty narrative.
 * MJ ELR evidence sections stay partial until the assessment states a count
 * (and trend / overallGrade / recommendation siblings exist).
 */
export function sectionFillState(
  content: Record<string, unknown> | undefined,
  section: SectionType
): SectionFillState {
  const fields = chatTargetFields(section, content);
  if (fields.length === 0) {
    return fieldFillState(content, section, primaryFieldForSection(section));
  }
  const states = fields.map((field) =>
    fieldFillState(content, section, field.targetField)
  );
  if (section === "cvp_equipment_sampling") {
    if (states.length === 0) return "empty";
    if (states.every((state) => state === "empty")) return "empty";
    if (states.every((state) => state === "filled")) return "filled";
    return "partial";
  }
  const aggregated: SectionFillState = states.every((state) => state === "empty")
    ? "empty"
    : states.some((state) => state === "filled")
      ? "filled"
      : "partial";
  return capVqSectionFillState(
    content,
    section,
    capElrSectionFillState(content, section, aggregated)
  );
}

function answersFillState(
  content: Record<string, unknown> | undefined
): SectionFillState {
  const answers = content?.answers;
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) {
    return "empty";
  }
  const values = Object.values(answers).filter(
    (value): value is string => typeof value === "string" && value.trim().length > 0
  );
  if (values.length === 0) return "empty";
  const chars = values.join(" ").replace(/\s+/g, " ").trim().length;
  if (chars < SECTION_PARTIAL_CHAR_LIMIT) return "partial";
  return "filled";
}

function capVqSectionFillState(
  content: Record<string, unknown> | undefined,
  section: SectionType,
  aggregated: SectionFillState
): SectionFillState {
  if (!section.startsWith("vq_")) return aggregated;
  const answerState = answersFillState(content);
  if (aggregated === "empty") return answerState;
  if (answerState === "filled" || aggregated === "filled") return "filled";
  if (answerState === "partial" || aggregated === "partial") return "partial";
  return aggregated;
}

/**
 * Chat-oriented field read: anchor `text` plus `readingText` with `[image:N]`
 * markers, appending vision payloads into `collected` (shared across fields).
 */
export function sectionFieldForChat(
  sectionContent: Record<string, unknown>,
  section: SectionType,
  targetField: string,
  collected: SectionInlineImage[]
): {
  text: string;
  readingText: string;
  imageCount: number;
  /** Coordinate-tagged view for table/list fields (present only when useful). */
  structuredText?: string;
  /** Existing tables in this field (present only when the field has one). */
  tables?: Array<{
    tableIndex: number;
    headers: string[];
    dataRowCount: number;
  }>;
} {
  if (!isRichTargetField(section, targetField)) {
    const text = getPlainTextFieldValue(sectionContent, targetField);
    return { text, readingText: text, imageCount: 0 };
  }
  const doc = getRichFieldValue(sectionContent, targetField);
  const text = flattenForAnchor(doc).text;
  const chat = flattenDocForChat(doc, {
    targetField,
    imageIndexStart: collected.length + 1,
    collected,
  });
  // Only surface the coordinate grid when the field actually has a table or
  // list (the renderer tags those with [row,col] / [index]).
  const structured = renderStructuredFieldView(doc);
  const structuredText = /\[\d+,\d+\]|\n\[\d+\] /.test(structured)
    ? structured
    : undefined;
  const tableInventory = summarizeTablesInDoc(doc).map(
    ({ tableIndex, headers, dataRowCount }) => ({
      tableIndex,
      headers,
      dataRowCount,
    })
  );
  return {
    text,
    readingText: chat.readingText,
    imageCount: chat.imageCount,
    structuredText,
    tables: tableInventory.length > 0 ? tableInventory : undefined,
  };
}

const ALL_DOCUMENT_TYPES: Record<DocumentType, true> = {
  investigation_report: true,
  design_verification: true,
  mechanical_design_verification: true,
  generic_document: true,
  quality_risk_assessment: true,
  equipment_lifecycle_report: true,
  failure_investigation_report: true,
  vendor_qualification: true,
  qualification_summary_report: true,
  cleaning_verification_protocol: true,
  biocompatibility_assessment: true,
};

/** Human label for a section (registry, then shared map, then title-cased key). */
export function sectionLabel(section: SectionType): string {
  if (section === CHAT_IDENTITY_SECTION) return "Cover identity";
  for (const type of Object.keys(ALL_DOCUMENT_TYPES) as DocumentType[]) {
    const match = getDocumentType(type).sections.find((s) => s.key === section);
    if (match) return match.label;
  }
  return displaySectionLabel(section);
}
