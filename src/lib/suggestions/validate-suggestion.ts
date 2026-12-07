import type { DocumentType, SectionType } from "@/db/schema";
import type { CommentRecord, EvaluationRecord } from "@/types/report";
import {
  parseAiFixCommentContent,
  sectionOrderWithOpenSuggestions,
  sortedOpenSuggestionsForSection,
} from "@/lib/ai/suggestion-gating";
import { isRichTargetField } from "@/lib/ai/suggest-target-fields";
import { getRichFieldValue } from "@/lib/suggestions/rich-field-value";
import { hashContent } from "@/lib/ai/content-hash";
import { richJsonToPlainText } from "@/lib/tiptap/rich-text";
import {
  flattenForAnchor,
  isApplyableStatus,
  probePlainEdit,
  probeRichEdit,
  type SuggestionEdit,
} from "@/lib/suggestions/locator";
import { normalizeSuggestionInsertText } from "@/lib/placeholders/normalize-suggestion-insert";
import { collapseWhitespace } from "@/lib/text/normalize-for-anchor";
import { getPlainTextFieldValue } from "@/lib/suggestions/plain-text-field-value";
import { effectivePlainTextContentPath } from "@/lib/suggestions/resolve-suggestion-field-path";
import { applyDrawingOperationToDoc } from "@/lib/drawings/apply-drawing";
import { applyTableOperationForPersist } from "@/lib/suggestions/table-operation";
import { resolveSuggestionMerge } from "@/lib/suggestions/resolve-merge";
import {
  mergedFieldDiffersFromCurrent,
  type MergeConflict,
} from "@/lib/suggestions/three-way-merge";
import { narrativeHasSuggestionMarks } from "@/lib/suggestions/apply-narrative-suggestion";

export type SuggestionLocateStatus =
  | "locatable"
  | "not_found"
  | "ambiguous"
  | "cross_cell";

export type SuggestionValidation = {
  locateStatus: SuggestionLocateStatus;
  /** Field moved relative to stored base, or a merge conflict remains. */
  documentChanged: boolean;
  canApply: boolean;
  canPreview: boolean;
  mergeStatus?: "clean" | "conflict" | "noop" | "legacy";
  wholeField?: boolean;
  /** When conflicted: each changed passage as written for, now, and proposed. */
  conflicts?: MergeConflict[];
};

export function suggestionEditFromComment(
  comment: CommentRecord
): SuggestionEdit {
  const payload = parseAiFixCommentContent(comment.content);
  return {
    anchorText: comment.anchorText ?? "",
    deleteText: payload.deleteText,
    insertText: payload.insertText,
    insertImage: payload.insertImage,
    removeImage: payload.removeImage,
    scope: payload.scope,
    second: payload.second,
    placeBeforePairedBlock: payload.placeBeforePairedBlock,
  };
}

/**
 * Markdown flatten used ONLY for redraft field-hash staleness.
 * Must stay on richJsonToPlainText so in-flight redraft hashes remain stable
 * after the locator consolidation (do not reuse the canonical gate flattener).
 */
function plainTextForFieldHash(
  section: SectionType,
  sectionContent: unknown,
  contentPath: string
): string {
  const record = sectionContent as Record<string, unknown>;
  if (isRichTargetField(section, contentPath)) {
    const doc = getRichFieldValue(record, contentPath);
    return richJsonToPlainText(doc, { tableFormat: "markdown" });
  }
  return getPlainTextFieldValue(record, contentPath);
}

/**
 * Hash of ONE field's text — the staleness snapshot for redrafts. Per-field so
 * accepting a draft in field A never flags a pending draft in field B.
 */
export function fieldContentHash(
  section: SectionType,
  sectionContent: unknown,
  contentPath: string
): string {
  return hashContent(
    plainTextForFieldHash(section, sectionContent, contentPath)
  );
}

/**
 * Merge can report noop when canonicalField collapses a still-pending
 * delete/insert (whitespace, parked citations, identity intent snapshot).
 * If the frozen payload still locates and its insert is not already in the
 * live field, preview and apply that span instead of hiding the card.
 */
export function frozenPayloadStillPending(
  comment: CommentRecord,
  section: SectionType,
  sectionContent: unknown,
  fieldContentPath?: string
): boolean {
  if (comment.kind === "ai_redraft") return false;
  const payload = parseAiFixCommentContent(comment.content);
  if (
    payload.tableOperation ||
    payload.tableOperationInvalid ||
    payload.drawingOperation
  ) {
    return false;
  }
  const record = sectionContent as Record<string, unknown>;
  const path = effectivePlainTextContentPath(
    section,
    comment.contentPath,
    fieldContentPath
  );
  const edit = suggestionEditFromComment(comment);
  const insert = collapseWhitespace(
    normalizeSuggestionInsertText(edit.insertText ?? "")
  );
  const primary = { ...edit, second: undefined };
  if (isRichTargetField(section, path)) {
    const doc = getRichFieldValue(record, path);
    const live = collapseWhitespace(flattenForAnchor(doc).text);
    if (insert.length > 0 && live.includes(insert)) return false;
    if (isApplyableStatus(probeRichEdit(doc, edit))) return true;
    return Boolean(edit.second && isApplyableStatus(probeRichEdit(doc, primary)));
  }
  const plain = getPlainTextFieldValue(record, path);
  const live = collapseWhitespace(plain);
  if (insert.length > 0 && live.includes(insert)) return false;
  if (isApplyableStatus(probePlainEdit(plain, edit))) return true;
  return Boolean(edit.second && isApplyableStatus(probePlainEdit(plain, primary)));
}

/** Check whether an open AI suggestion still applies to the current section content. */
export function validateSuggestionLocate(
  comment: CommentRecord,
  section: SectionType,
  sectionContent: unknown,
  /** When validating from a specific plain-text editor, resolves legacy paths. */
  fieldContentPath?: string,
  documentType: DocumentType = "investigation_report"
): SuggestionValidation {
  void documentType;
  if (comment.kind === "ai_fix") {
    const payload = parseAiFixCommentContent(comment.content);
    if (payload.identityOperation) {
      return {
        locateStatus: "locatable",
        documentChanged: false,
        canApply: true,
        canPreview: true,
      };
    }
  }
  const record = sectionContent as Record<string, unknown>;
  const resolved = resolveSuggestionMerge({
    section,
    comment,
    sectionContent: record,
    fieldContentPath,
  });
  if (resolved.merge) {
    if (resolved.merge.status === "noop") {
      if (mergedFieldDiffersFromCurrent(resolved.current, resolved.merge.merged)) {
        return {
          locateStatus: "locatable",
          documentChanged: false,
          canApply: true,
          canPreview: true,
          mergeStatus: "clean",
          wholeField: resolved.wholeField,
        };
      }
      if (
        !frozenPayloadStillPending(
          comment,
          section,
          sectionContent,
          fieldContentPath
        )
      ) {
        return {
          locateStatus: "locatable",
          documentChanged: false,
          canApply: false,
          canPreview: false,
          mergeStatus: "noop",
          wholeField: resolved.wholeField,
        };
      }
      // Frozen delete/insert still changes the live field. Skip merge identity
      // so the editor locates that span.
    } else if (resolved.merge.status === "conflict") {
      return {
        locateStatus: "locatable",
        documentChanged: true,
        canApply: true,
        canPreview: true,
        mergeStatus: "conflict",
        wholeField: resolved.wholeField,
        conflicts: resolved.conflicts,
      };
    } else {
      return {
        locateStatus: "locatable",
        documentChanged: false,
        canApply: true,
        canPreview: true,
        mergeStatus: "clean",
        wholeField: resolved.wholeField,
      };
    }
  }

  // Legacy rows without base/intent: locate the frozen span. Hashes are not read.
  if (comment.kind === "ai_redraft") {
    return {
      locateStatus: "locatable",
      documentChanged: false,
      canApply: true,
      canPreview: true,
      mergeStatus: "legacy",
      wholeField: true,
    };
  }

  const path = effectivePlainTextContentPath(
    section,
    comment.contentPath,
    fieldContentPath
  );
  const payload = parseAiFixCommentContent(comment.content);

  if (payload.tableOperationInvalid) {
    return {
      locateStatus: "not_found",
      documentChanged: true,
      canApply: false,
      canPreview: false,
      mergeStatus: "legacy",
    };
  }

  if (
    (payload.insertImage || payload.removeImage || payload.drawingOperation) &&
    !isRichTargetField(section, path)
  ) {
    return {
      locateStatus: "not_found",
      documentChanged: true,
      canApply: false,
      canPreview: false,
      mergeStatus: "legacy",
    };
  }

  if (payload.tableOperation) {
    if (!isRichTargetField(section, path)) {
      return {
        locateStatus: "not_found",
        documentChanged: true,
        canApply: false,
        canPreview: false,
        mergeStatus: "legacy",
      };
    }
    const doc = getRichFieldValue(record, path);
    // Painted table previews put insert marks in empty cells. cellPlainText
    // includes those marks, so expectedText "" looks stale and inject never
    // re-runs (canPreview false). Treat the live marks as the preview.
    if (narrativeHasSuggestionMarks(doc, comment.id)) {
      return {
        locateStatus: "locatable",
        documentChanged: false,
        canApply: true,
        canPreview: true,
        mergeStatus: "legacy",
      };
    }
    const result = applyTableOperationForPersist(doc, payload.tableOperation, {
      section,
      targetField: path,
    });
    if (!result.ok) {
      if (result.status === "already_present") {
        return {
          locateStatus: "locatable",
          documentChanged: false,
          canApply: false,
          canPreview: false,
          mergeStatus: "noop",
        };
      }
      return {
        locateStatus: "not_found",
        documentChanged: true,
        canApply: false,
        canPreview: false,
        mergeStatus: "legacy",
      };
    }
    // Do not probe payload.second here. An empty-anchor Citations: append
    // that fails locate used to mark the whole table card stale so inject
    // never painted cells. Inject and Apply still try the second separately.
    return {
      locateStatus: "locatable",
      documentChanged: false,
      canApply: true,
      canPreview: true,
      mergeStatus: "legacy",
    };
  }

  if (payload.drawingOperation) {
    if (!isRichTargetField(section, path)) {
      return {
        locateStatus: "not_found",
        documentChanged: true,
        canApply: false,
        canPreview: false,
        mergeStatus: "legacy",
      };
    }
    const doc = getRichFieldValue(record, path);
    const result = applyDrawingOperationToDoc(doc, payload.drawingOperation);
    if (!result.ok) {
      return {
        locateStatus: "not_found",
        documentChanged: true,
        canApply: false,
        canPreview: false,
        mergeStatus: "legacy",
      };
    }
    if (result.status === "already_present") {
      return {
        locateStatus: "locatable",
        documentChanged: false,
        canApply: false,
        canPreview: false,
        mergeStatus: "noop",
      };
    }
    return {
      locateStatus: "locatable",
      documentChanged: false,
      canApply: true,
      canPreview: true,
      mergeStatus: "legacy",
    };
  }

  const edit = suggestionEditFromComment(comment);

  let locateStatus: SuggestionLocateStatus;
  if (isRichTargetField(section, path)) {
    const doc = getRichFieldValue(record, path);
    const status = probeRichEdit(doc, edit);
    locateStatus = mapProbeStatus(status);
  } else {
    const plain = getPlainTextFieldValue(record, path);
    const status = probePlainEdit(plain, edit);
    locateStatus = mapProbeStatus(status);
  }

  return {
    locateStatus,
    documentChanged: locateStatus !== "locatable",
    canApply: locateStatus === "locatable",
    canPreview: locateStatus === "locatable",
    mergeStatus: "legacy",
  };
}

function mapProbeStatus(
  status: ReturnType<typeof probeRichEdit>
): SuggestionLocateStatus {
  if (isApplyableStatus(status)) return "locatable";
  if (status === "ambiguous") return "ambiguous";
  if (status === "cross_cell") return "cross_cell";
  return "not_found";
}

/**
 * Review queue: locatable cards first (so a new edit is not hidden behind a
 * stale sibling), then cards that no longer locate. Severity order is kept
 * inside each group.
 */
export function reviewOrderOpenSuggestions(
  section: SectionType,
  comments: CommentRecord[],
  evaluations: EvaluationRecord[],
  sectionContent: unknown
): CommentRecord[] {
  const open = sortedOpenSuggestionsForSection(section, comments, evaluations);
  const locatable: CommentRecord[] = [];
  const stale: CommentRecord[] = [];
  for (const comment of open) {
    if (validateSuggestionLocate(comment, section, sectionContent).canPreview) {
      locatable.push(comment);
    } else {
      stale.push(comment);
    }
  }
  return [...locatable, ...stale];
}

/** Card/preview target: first locatable in the review queue, else the stale head. */
export function firstPreviewableOpenSuggestion(
  section: SectionType,
  comments: CommentRecord[],
  evaluations: EvaluationRecord[],
  sectionContent: unknown
): CommentRecord | null {
  return (
    reviewOrderOpenSuggestions(
      section,
      comments,
      evaluations,
      sectionContent
    )[0] ?? null
  );
}

/**
 * Review queue plus which card to show. `queueHeadCommentId` moves that
 * open comment to the front (a review-card apply while another suggestion
 * is already queued). `preferredCommentId` wins as the visible card when
 * that comment is still open (focused mark, or the promoted head).
 * Otherwise the locatable head.
 */
export function preferredOpenSuggestion(args: {
  section: SectionType;
  comments: CommentRecord[];
  evaluations: EvaluationRecord[];
  sectionContent: unknown;
  preferredCommentId?: string | null;
  queueHeadCommentId?: string | null;
}): {
  ordered: CommentRecord[];
  active: CommentRecord | null;
  index: number;
} {
  const reviewed = reviewOrderOpenSuggestions(
    args.section,
    args.comments,
    args.evaluations,
    args.sectionContent
  );
  const headIndex = args.queueHeadCommentId
    ? reviewed.findIndex((comment) => comment.id === args.queueHeadCommentId)
    : -1;
  const ordered =
    headIndex > 0
      ? [
          reviewed[headIndex]!,
          ...reviewed.slice(0, headIndex),
          ...reviewed.slice(headIndex + 1),
        ]
      : reviewed;
  if (ordered.length === 0) {
    return { ordered, active: null, index: 0 };
  }
  if (args.preferredCommentId) {
    const index = ordered.findIndex((c) => c.id === args.preferredCommentId);
    if (index >= 0) {
      return { ordered, active: ordered[index]!, index };
    }
  }
  return { ordered, active: ordered[0]!, index: 0 };
}

export function countStaleOpenSuggestions(
  section: SectionType,
  comments: CommentRecord[],
  evaluations: EvaluationRecord[],
  sectionContent: unknown
): { total: number; stale: number } {
  const open = sortedOpenSuggestionsForSection(section, comments, evaluations);
  let stale = 0;
  for (const c of open) {
    if (!validateSuggestionLocate(c, section, sectionContent).canApply) stale++;
  }
  return { total: open.length, stale };
}

/**
 * Document-wide open AI suggestions. `locatable` is the Apply-all count;
 * `total` includes stale leftovers so Dismiss all can still clear them.
 * Sections that are not in `sectionOrder` but still have an open AI
 * comment (no-criteria QSR/ELR fields) are appended so the header does
 * not hide after the last evaluatable card is dismissed.
 */
export function countOpenSuggestionsForReport(
  sectionOrder: readonly SectionType[],
  comments: readonly CommentRecord[],
  evaluations: readonly EvaluationRecord[],
  sectionContentFor: (section: SectionType) => unknown
): { total: number; locatable: number } {
  let total = 0;
  let locatable = 0;
  for (const section of sectionOrderWithOpenSuggestions(
    sectionOrder,
    comments
  )) {
    const open = sortedOpenSuggestionsForSection(
      section,
      [...comments],
      [...evaluations]
    );
    total += open.length;
    const content = sectionContentFor(section);
    for (const c of open) {
      if (validateSuggestionLocate(c, section, content).canApply) {
        locatable += 1;
      }
    }
  }
  return { total, locatable };
}

/** User-facing explanation when a suggestion cannot be applied. */
export function suggestionStaleMessage(validation: SuggestionValidation): string {
  if (validation.mergeStatus === "noop") {
    return "This change is already in the document.";
  }
  if (validation.mergeStatus === "conflict") {
    return "The text this suggestion was written for has changed since. Apply anyway replaces the current wording with the suggestion's.";
  }
  if (validation.locateStatus === "ambiguous") {
    return "This suggestion matches multiple places in the text. Dismiss it and use Suggest fixes again, or edit manually.";
  }
  if (validation.locateStatus === "cross_cell") {
    return "This suggestion spans multiple table cells and cannot be applied safely. Dismiss it and use Suggest fixes again, or edit manually.";
  }
  if (validation.documentChanged) {
    return "The document changed after this suggestion was created and the edit no longer fits. Dismiss it or run Suggest fixes again.";
  }
  return "The suggested text is no longer in the document (another edit may have removed it). Dismiss it or run Suggest fixes again.";
}
