import type { JSONContent } from "@tiptap/core";
import type { DocumentType, SectionType } from "@/db/schema";
import type { CommentRecord } from "@/types/report";
import { isRichTargetField } from "@/lib/ai/suggest-target-fields";
import {
  parseAiFixCommentContent,
  parseAiRedraftCommentContent,
} from "@/lib/ai/suggestion-gating";
import {
  acceptPendingNarrativeSuggestion,
  applyNarrativeSuggestion,
  applyNarrativeSuggestionAsRevision,
  buildSuggestionEdit,
  commitNarrativeSuggestionMarks,
  narrativeHasSuggestionMarks,
  removePendingNarrativeSuggestion,
} from "@/lib/suggestions/apply-narrative-suggestion";
import { applyStructuredFieldSuggestion } from "@/lib/suggestions/apply-field";
import { applyRedraftToSection } from "@/lib/suggestions/apply-redraft";
import { PlaceholderPreservationError } from "@/lib/placeholders/preservation";
import {
  suggestionsSupersededBy,
  resolutionReasonSupersededBy,
  withResolutionReason,
} from "@/lib/suggestions/supersession";
import { AI_AUTHOR_ID } from "@/lib/ai/constants";
import { buildTrackedDiffDoc } from "@/lib/suggestions/tracked-diff";
import { markdownToDoc } from "@/lib/tiptap/markdown-to-doc";
import type { SuggestionApplyMode } from "@/lib/document-types";
import { isCvpSectionKey } from "@/lib/document-types/cvp/sections";
import { ensureCvpEquipmentFieldContent } from "@/lib/document-types/cvp/equipment-sampling";
import { GENERIC_DOCUMENT_SECTION } from "@/lib/document-types/generic/sections";
import {
  isApplyableStatus,
  type LocateStatus,
  probePlainEdit,
  probeRichEdit,
} from "@/lib/suggestions/locator";
import {
  CommentPersistError,
  patchCommentStatus,
  patchCommentStatuses,
} from "@/lib/suggestions/persist-comment-status";
import { getPlainTextFieldValue } from "@/lib/suggestions/plain-text-field-value";
import { getRichFieldValue, setRichFieldValue } from "@/lib/suggestions/rich-field-value";
import { resolveSuggestionFieldPath } from "@/lib/suggestions/resolve-suggestion-field-path";
import { applyDrawingOperationToDoc } from "@/lib/drawings/apply-drawing";
import {
  applyTableOperationForPersist,
  type DocumentTableContent,
} from "@/lib/suggestions/table-operation";
import {
  cascadeFilledTableCaptionsInSections,
  documentContentsFromReportState,
  relatedSectionContentsAfterCascade,
} from "@/lib/suggestions/document-table-number";
import { suggestionEditFromComment, frozenPayloadStillPending } from "@/lib/suggestions/validate-suggestion";
import type { PlannedOperation } from "@/lib/suggestions/diff-plan";
import {
  persistMergedAsTrackedChange,
  resolveSuggestionMerge,
  writeMergedField,
} from "@/lib/suggestions/resolve-merge";
import { mergedFieldDiffersFromCurrent } from "@/lib/suggestions/three-way-merge";
import { findOpenBlockPair } from "@/lib/suggestions/same-turn-block-pair";
import { fetchWithKeepaliveIfSmall } from "@/lib/suggestions/keepalive-fetch";
import {
  identityBaseFromPayload,
  identityIntentFromPayload,
  isIdentitySuggestion,
  mergeIdentitySuggestion,
} from "@/lib/suggestions/identity-suggestion";
import type { ChatIdentityReport } from "@/lib/ai/chat/identity";

/** Same copy as `DUPLICATE_DOCUMENT_NO_ERROR` — keep client-safe (no `@/db`). */
const IDENTITY_DUPLICATE_DOCUMENT_NO_ERROR =
  "You already have a report with this document number";

export type IdentityApplyPatch = {
  documentNo?: string;
  date?: string;
  metadata?: Record<string, unknown>;
  updatedAt?: string;
};

export type AcceptSuggestionResult =
  | {
      ok: true;
      nextSection: Record<string, unknown>;
      nextRelatedSections?: Partial<Record<SectionType, Record<string, unknown>>>;
      remainder?: "conflict";
      dismissed: CommentRecord[];
      nextIdentity?: IdentityApplyPatch;
    }
  | {
      ok: false;
      reason:
        | LocateStatus
        | "save_failed"
        | "status_failed"
        | "placeholder_conflict"
        | "duplicate_document_no"
        | "conflict";
      error?: unknown;
    };

export type DismissSuggestionResult =
  | { ok: true; nextSection: Record<string, unknown> | null }
  | { ok: false; reason: "status_failed" | "save_failed"; error?: unknown };

export class IdentityDuplicateError extends Error {
  constructor(message = IDENTITY_DUPLICATE_DOCUMENT_NO_ERROR) {
    super(message);
    this.name = "IdentityDuplicateError";
  }
}

export class SectionPersistError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "SectionPersistError";
    this.status = status;
  }
}

export type ApplySuggestionToContentArgs = {
  section: SectionType;
  comment: CommentRecord;
  sectionContent: Record<string, unknown>;
  fieldContentPath?: string;
  applyMode?: SuggestionApplyMode;
  /**
   * Same-turn pair apply: the block is still a pending suggestion, so the
   * lead-in must body-append rather than jump in front of an existing table.
   */
  ignorePlaceBeforePairedBlock?: boolean;
  /** Filled tables in document order — used to assign `Table N` on apply. */
  documentContents?: readonly DocumentTableContent[];
  /**
   * Apply anyway: where the text the card was written for has changed, the
   * card's version replaces it. Without it a conflicted card writes nothing.
   */
  force?: boolean;
};

export type ApplySuggestionToContentResult =
  | {
      ok: true;
      nextSection: Record<string, unknown>;
      operations?: PlannedOperation[];
    }
  | { ok: false; reason: LocateStatus | "noop" | "placeholder_conflict" | "conflict" };

export const SUGGESTION_CONFLICT_MESSAGE =
  "The text this suggestion was written for has changed. Use Apply anyway on the card, or Dismiss it.";

export const PLACEHOLDER_CONFLICT_MESSAGE =
  "This rewrite would wipe filled placeholders. Dismiss it or use a targeted edit.";

/**
 * Locate and apply one suggestion in memory. No network. Bulk apply uses this
 * so a section can persist once after every locatable edit is in the doc.
 */
export function applySuggestionToContent(
  args: ApplySuggestionToContentArgs
): ApplySuggestionToContentResult {
  const {
    section,
    comment,
    fieldContentPath,
    applyMode = "final",
    ignorePlaceBeforePairedBlock = false,
  } = args;
  const persistAsTrackedChange = applyMode === "tracked_change";
  const headingNodes =
    persistAsTrackedChange ||
    isCvpSectionKey(section) ||
    section === GENERIC_DOCUMENT_SECTION;
  const path = resolveSuggestionFieldPath(
    section,
    comment.contentPath,
    fieldContentPath ?? comment.contentPath ?? "narrative"
  );
  const sectionContent =
    section === "cvp_equipment_sampling"
      ? ensureCvpEquipmentFieldContent(args.sectionContent, path)
      : args.sectionContent;

  const resolved = resolveSuggestionMerge({
    section,
    comment,
    sectionContent,
    fieldContentPath,
    force: args.force,
  });
  if (resolved.merge?.status === "conflict" && !args.force) {
    return { ok: false, reason: "conflict" };
  }
  if (resolved.merge) {
    const writeMerged =
      resolved.merge.status !== "noop" ||
      mergedFieldDiffersFromCurrent(resolved.current, resolved.merge.merged);
    if (!writeMerged) {
      if (
        !frozenPayloadStillPending(
          comment,
          section,
          sectionContent,
          fieldContentPath
        )
      ) {
        return { ok: false, reason: "noop" };
      }
    } else {
      const merged = resolved.merge.merged;
      let nextSection = writeMergedField({
        sectionContent,
        section,
        path: resolved.path,
        merged,
      });
      if (
        persistAsTrackedChange &&
        isRichTargetField(section, resolved.path) &&
        typeof resolved.current !== "string" &&
        typeof merged !== "string"
      ) {
        nextSection = setRichFieldValue(
          sectionContent,
          resolved.path,
          persistMergedAsTrackedChange({
            current: resolved.current,
            merged,
            commentId: comment.id,
            createdAt: comment.createdAt,
          })
        );
      }
      return { ok: true, nextSection, operations: resolved.operations };
    }
  }

  if (comment.kind === "ai_redraft") {
    const redraft = parseAiRedraftCommentContent(comment.content);
    try {
      const nextSection =
        persistAsTrackedChange && isRichTargetField(section, path)
          ? setRichFieldValue(
              sectionContent,
              path,
              buildTrackedDiffDoc(
                getRichFieldValue(sectionContent, path),
                markdownToDoc(redraft.markdown, { headingNodes: true }),
                {
                  id: comment.id,
                  authorId: AI_AUTHOR_ID,
                  status: "accepted",
                  createdAt: new Date().toISOString(),
                  kind: "redraft",
                }
              )
            )
          : applyRedraftToSection(
              sectionContent,
              section,
              path,
              redraft.markdown,
              { headingNodes }
            );
      return { ok: true, nextSection };
    } catch (error) {
      if (error instanceof PlaceholderPreservationError) {
        return { ok: false, reason: "placeholder_conflict" };
      }
      throw error;
    }
  }

  const payload = parseAiFixCommentContent(comment.content);
  if (payload.tableOperationInvalid) {
    return { ok: false, reason: "not_found" };
  }
  if (payload.tableOperation) {
    if (!isRichTargetField(section, path)) {
      return { ok: false, reason: "not_found" };
    }
    const doc = getRichFieldValue(sectionContent, path);
    // Live/persisted table previews paint pending insert marks into empty
    // cells (and may already have inserted extra rows). cellPlainText includes
    // those marks, so expectedText "" looks stale and Apply-all skips the
    // fill. Commit the preview the same way narrative Apply does.
    if (narrativeHasSuggestionMarks(doc, comment.id)) {
      const nextDoc = persistAsTrackedChange
        ? commitNarrativeSuggestionMarks(doc, comment.id)
        : acceptPendingNarrativeSuggestion(doc, comment.id);
      return {
        ok: true,
        nextSection: setRichFieldValue(sectionContent, path, nextDoc),
      };
    }
    const result = applyTableOperationForPersist(doc, payload.tableOperation, {
      section,
      targetField: path,
      documentContents: args.documentContents,
    });
    if (!result.ok) {
      return {
        ok: false,
        reason: result.status === "already_present" ? "noop" : "not_found",
      };
    }
    let nextDoc = result.doc;
    if (payload.second) {
      try {
        const secondEdit = {
          anchorText: payload.second.anchorText,
          deleteText: payload.second.deleteText,
          insertText: payload.second.insertText,
          scope: payload.second.scope,
        };
        nextDoc =
          applyMode === "tracked_change"
            ? applyNarrativeSuggestionAsRevision(nextDoc, comment.id, secondEdit)
            : applyNarrativeSuggestion(nextDoc, comment.id, secondEdit);
      } catch {
        return { ok: false, reason: "not_found" };
      }
    }
    if (persistAsTrackedChange) {
      nextDoc = commitNarrativeSuggestionMarks(nextDoc, comment.id);
    }
    return { ok: true, nextSection: setRichFieldValue(sectionContent, path, nextDoc) };
  }

  if (payload.drawingOperation) {
    if (!isRichTargetField(section, path)) {
      return { ok: false, reason: "not_found" };
    }
    const doc = getRichFieldValue(sectionContent, path);
    const result = applyDrawingOperationToDoc(doc, payload.drawingOperation);
    if (!result.ok) {
      return { ok: false, reason: "not_found" };
    }
    if (result.status === "already_present") {
      return { ok: false, reason: "noop" };
    }
    return {
      ok: true,
      nextSection: setRichFieldValue(sectionContent, path, result.doc),
    };
  }

  const edit = suggestionEditFromComment(comment);
  if (ignorePlaceBeforePairedBlock) {
    edit.placeBeforePairedBlock = undefined;
  }

  if (isRichTargetField(section, path)) {
    const persistMarks = applyMode === "tracked_change";
    const doc = getRichFieldValue(sectionContent, path);
    const alreadyMarked = narrativeHasSuggestionMarks(doc, comment.id);
    const status = probeRichEdit(doc, edit);
    if (!isApplyableStatus(status) && !alreadyMarked) {
      return { ok: false, reason: status };
    }
    let nextDoc: JSONContent;
    if (persistMarks) {
      nextDoc = alreadyMarked
        ? doc
        : applyNarrativeSuggestionAsRevision(doc, comment.id, edit);
      nextDoc = commitNarrativeSuggestionMarks(nextDoc, comment.id);
    } else {
      nextDoc = alreadyMarked
        ? acceptPendingNarrativeSuggestion(doc, comment.id)
        : applyNarrativeSuggestion(doc, comment.id, edit);
    }
    return { ok: true, nextSection: setRichFieldValue(sectionContent, path, nextDoc) };
  }

  const plain = getPlainTextFieldValue(sectionContent, path);
  const status = probePlainEdit(plain, edit);
  if (!isApplyableStatus(status)) {
    return { ok: false, reason: status };
  }

  try {
    return {
      ok: true,
      nextSection: applyStructuredFieldSuggestion(
        sectionContent,
        path,
        payload.insertText,
        payload.deleteText,
        comment.anchorText,
        payload.second
      ),
    };
  } catch {
    return { ok: false, reason: "not_found" };
  }
}

/** Strip pending preview marks for one suggestion. Null when the field is unchanged. */
export function stripSuggestionFromContent(args: {
  section: SectionType;
  comment: CommentRecord;
  sectionContent: Record<string, unknown>;
  fieldContentPath?: string;
}): Record<string, unknown> | null {
  const path = resolveSuggestionFieldPath(
    args.section,
    args.comment.contentPath,
    args.fieldContentPath ?? args.comment.contentPath ?? "narrative"
  );
  if (!isRichTargetField(args.section, path)) return null;
  const doc = getRichFieldValue(args.sectionContent, path);
  if (!narrativeHasSuggestionMarks(doc, args.comment.id)) return null;
  return setRichFieldValue(
    args.sectionContent,
    path,
    removePendingNarrativeSuggestion(doc, args.comment.id)
  );
}

export async function patchSection(
  reportId: string,
  section: SectionType,
  content: Record<string, unknown>
): Promise<void> {
  let res: Response;
  try {
    const body = JSON.stringify({ content });
    res = await fetchWithKeepaliveIfSmall(
      `/api/reports/${reportId}/sections/${section}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body,
      }
    );
  } catch {
    throw new SectionPersistError(0, "Could not save section. Please try again.");
  }
  if (res.ok) return;
  if (res.status === 403) {
    throw new SectionPersistError(
      403,
      "You can't save changes to this report."
    );
  }
  throw new SectionPersistError(
    res.status,
    `Save failed (${res.status})`
  );
}

function applyCaptionCascadeToAppliedSection(args: {
  documentType?: DocumentType;
  reportSections?: Readonly<Partial<Record<string, unknown>>>;
  section: SectionType;
  content: Record<string, unknown>;
}): {
  content: Record<string, unknown>;
  related: Partial<Record<SectionType, Record<string, unknown>>>;
} {
  if (!args.documentType || !args.reportSections) {
    return { content: args.content, related: {} };
  }
  const cascaded = cascadeFilledTableCaptionsInSections({
    documentType: args.documentType,
    sections: {
      ...args.reportSections,
      [args.section]: args.content,
    },
  });
  const primary = cascaded.sections[args.section];
  const content =
    primary && typeof primary === "object"
      ? (primary as Record<string, unknown>)
      : args.content;
  return {
    content,
    related: relatedSectionContentsAfterCascade({
      primarySection: args.section,
      changedSections: cascaded.changedSections,
      sections: cascaded.sections,
    }),
  };
}

export function applyRelatedSectionUpdates(
  replaceSection: (section: SectionType, content: unknown) => void,
  related: Partial<Record<SectionType, Record<string, unknown>>> | undefined
): void {
  if (!related) return;
  for (const [section, content] of Object.entries(related)) {
    if (!content) continue;
    replaceSection(section as SectionType, content);
  }
}

async function patchSectionAndRelated(
  reportId: string,
  section: SectionType,
  content: Record<string, unknown>,
  related: Partial<Record<SectionType, Record<string, unknown>>>
): Promise<void> {
  await patchSection(reportId, section, content);
  for (const [relatedSection, relatedContent] of Object.entries(related)) {
    if (!relatedContent) continue;
    await patchSection(
      reportId,
      relatedSection as SectionType,
      relatedContent
    );
  }
}

async function patchIdentityReport(
  reportId: string,
  body: IdentityApplyPatch
): Promise<{ report: IdentityApplyPatch }> {
  const res = await fetchWithKeepaliveIfSmall(`/api/reports/${reportId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (res.status === 409) {
    throw new IdentityDuplicateError();
  }
  if (!res.ok) {
    throw new SectionPersistError(res.status, "Failed to save identity");
  }
  return (await res.json()) as { report: IdentityApplyPatch };
}

async function acceptIdentitySuggestion(args: {
  reportId: string;
  comment: CommentRecord;
  documentType: DocumentType;
  identityCurrent: ChatIdentityReport;
}): Promise<AcceptSuggestionResult> {
  const payload = parseAiFixCommentContent(args.comment.content);
  const merged = mergeIdentitySuggestion({
    documentType: args.documentType,
    live: args.identityCurrent,
    base: identityBaseFromPayload(payload),
    intent: identityIntentFromPayload(payload),
  });
  if (merged.status === "already_present") {
    const dismissedContent = withResolutionReason(
      args.comment.content,
      "already_present"
    );
    try {
      await patchCommentStatus(args.reportId, args.comment.id, "dismissed", {
        content: dismissedContent,
      });
    } catch (error) {
      return { ok: false, reason: "status_failed", error };
    }
    return {
      ok: true,
      nextSection: {},
      dismissed: [
        {
          ...args.comment,
          status: "dismissed",
          content: dismissedContent,
        },
      ],
    };
  }

  const body: IdentityApplyPatch = {};
  if (merged.documentNo !== undefined) body.documentNo = merged.documentNo;
  if (merged.date !== undefined) body.date = merged.date.toISOString();
  if (merged.metadata !== undefined) body.metadata = merged.metadata;

  let saved: { report: IdentityApplyPatch };
  try {
    saved = await patchIdentityReport(args.reportId, body);
  } catch (error) {
    if (error instanceof IdentityDuplicateError) {
      return { ok: false, reason: "duplicate_document_no", error };
    }
    return { ok: false, reason: "save_failed", error };
  }

  try {
    await patchCommentStatus(args.reportId, args.comment.id, "resolved");
  } catch (error) {
    return { ok: false, reason: "status_failed", error };
  }

  return {
    ok: true,
    nextSection: {},
    dismissed: [],
    remainder: merged.status === "conflict" ? "conflict" : undefined,
    nextIdentity: identityPatchFromSave(body, saved.report),
  };
}

function identityDateString(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  return typeof value === "string" ? value : String(value);
}

/** PATCH body first so applied fields land even if the JSON report is partial. */
function identityPatchFromSave(
  body: IdentityApplyPatch,
  saved: IdentityApplyPatch
): IdentityApplyPatch {
  const updatedAt =
    identityDateString(saved.updatedAt) ?? new Date().toISOString();
  return {
    ...body,
    ...(saved.documentNo !== undefined ? { documentNo: saved.documentNo } : {}),
    ...(saved.date !== undefined
      ? { date: identityDateString(saved.date) }
      : {}),
    ...(saved.metadata !== undefined ? { metadata: saved.metadata } : {}),
    updatedAt,
  };
}

/**
 * Single writer for accepting an AI suggestion from any UI surface.
 * Order: locate → apply → PATCH section → flip comment status.
 * A failure before the status flip leaves the comment open.
 */
export async function acceptSuggestion(args: {
  reportId: string;
  section: SectionType;
  comment: CommentRecord;
  sectionContent: Record<string, unknown>;
  /** Optional field path override for plain-text editors with legacy paths. */
  fieldContentPath?: string;
  /** How to persist the applied edit. Default `final` (investigation/DV). */
  applyMode?: SuggestionApplyMode;
  /** Open siblings used to compute range-containment supersession. */
  openComments?: readonly CommentRecord[];
  documentType?: DocumentType;
  reportSections?: Readonly<Partial<Record<string, unknown>>>;
  /** Live cover/header scalars — required to apply an identity card. */
  identityCurrent?: ChatIdentityReport;
  /** Apply anyway: the card's version wins where its text changed. */
  force?: boolean;
}): Promise<AcceptSuggestionResult> {
  if (isIdentitySuggestion(args.comment)) {
    if (!args.documentType || !args.identityCurrent) {
      return { ok: false, reason: "not_found" };
    }
    return acceptIdentitySuggestion({
      reportId: args.reportId,
      comment: args.comment,
      documentType: args.documentType,
      identityCurrent: args.identityCurrent,
    });
  }
  const pair = findOpenBlockPair(args.comment, args.openComments ?? []);
  const sequence =
    pair && pair.leadIn.id !== pair.block.id
      ? [pair.leadIn, pair.block]
      : [args.comment];
  const uniqueSequence = sequence.filter(
    (item, index, all) => all.findIndex((comment) => comment.id === item.id) === index
  );
  let content = args.sectionContent;
  const resolved: CommentRecord[] = [];
  const operationsById = new Map<string, PlannedOperation[]>();
  for (const item of uniqueSequence) {
    const documentContents =
      args.documentType && args.reportSections
        ? documentContentsFromReportState({
            documentType: args.documentType,
            sections: {
              ...args.reportSections,
              [args.section]: content,
            },
            comments: args.openComments ?? [],
            exceptCommentId: item.id,
          })
        : undefined;
    const next = applySuggestionToContent({
      ...args,
      comment: item,
      sectionContent: content,
      documentContents,
      ignorePlaceBeforePairedBlock:
        uniqueSequence.length > 1 && item.id === uniqueSequence[0]?.id,
      force: args.force && item.id === args.comment.id,
    });
    if (!next.ok) {
      if (next.reason === "noop" && item.id === args.comment.id) {
        try {
          await patchCommentStatus(args.reportId, args.comment.id, "dismissed", {
            content: withResolutionReason(
              args.comment.content,
              "already_present"
            ),
          });
        } catch (error) {
          return { ok: false, reason: "status_failed", error };
        }
        return { ok: true, nextSection: args.sectionContent, dismissed: [] };
      }
      // A conflicted card writes nothing and stays open for the resolver.
      if (item.id === args.comment.id) {
        return {
          ok: false,
          reason: next.reason === "noop" ? "not_found" : next.reason,
        };
      }
      continue;
    }
    content = next.nextSection;
    resolved.push(item);
    if (next.operations) operationsById.set(item.id, next.operations);
  }
  if (resolved.length === 0) {
    return { ok: false, reason: "not_found" };
  }
  const cascaded = applyCaptionCascadeToAppliedSection({
    documentType: args.documentType,
    reportSections: args.reportSections,
    section: args.section,
    content,
  });
  content = cascaded.content;
  const resolvedIds = new Set(resolved.map((item) => item.id));
  const superseded = suggestionsSupersededBy(args.comment, {
    section: args.section,
    comments: args.openComments ?? [],
    sectionContent: args.sectionContent,
  }).filter((sibling) => !resolvedIds.has(sibling.id));
  try {
    await patchSectionAndRelated(
      args.reportId,
      args.section,
      content,
      cascaded.related
    );
  } catch (error) {
    return { ok: false, reason: "save_failed", error };
  }
  const dismissed = superseded.map((sibling) => ({
    ...sibling,
    status: "dismissed" as const,
    content: withResolutionReason(
      sibling.content,
      resolutionReasonSupersededBy(args.comment.id)
    ),
  }));
  try {
    for (const item of resolved) {
      const operations = operationsById.get(item.id);
      await patchCommentStatus(args.reportId, item.id, "resolved", {
        operations: operations?.map((op) => ({
          opIndex: op.opIndex,
          coverage: op.coverage,
          classification: op.classification,
        })),
      });
    }
    const contentById: Record<string, string> = {};
    for (const sibling of dismissed) {
      contentById[sibling.id] = sibling.content;
    }
    if (dismissed.length > 0) {
      await patchCommentStatuses(
        args.reportId,
        dismissed.map((c) => c.id),
        "dismissed",
        contentById
      );
    }
  } catch (error) {
    return { ok: false, reason: "status_failed", error };
  }
  return {
    ok: true,
    nextSection: content,
    nextRelatedSections: cascaded.related,
    dismissed,
  };
}

/**
 * Single writer for dismissing an AI suggestion.
 * Order: strip rich preview marks (if any) → PATCH section (if changed) → flip status.
 * Plain fields have no marks to strip.
 */
export async function dismissSuggestion(args: {
  reportId: string;
  section: SectionType;
  comment: CommentRecord;
  sectionContent: Record<string, unknown>;
  fieldContentPath?: string;
}): Promise<DismissSuggestionResult> {
  if (isIdentitySuggestion(args.comment)) {
    try {
      await patchCommentStatus(args.reportId, args.comment.id, "dismissed");
    } catch (error) {
      return { ok: false, reason: "status_failed", error };
    }
    return { ok: true, nextSection: null };
  }
  const nextSection = stripSuggestionFromContent(args);
  if (nextSection) {
    try {
      await patchSection(args.reportId, args.section, nextSection);
    } catch (error) {
      return { ok: false, reason: "save_failed", error };
    }
  }

  try {
    await patchCommentStatus(args.reportId, args.comment.id, "dismissed");
  } catch (error) {
    return { ok: false, reason: "status_failed", error };
  }

  return { ok: true, nextSection };
}

export { CommentPersistError, buildSuggestionEdit };
