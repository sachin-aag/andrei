/**
 * Resolve a stored suggestion against live field content.
 * Pure / isomorphic — no DB.
 */
import type { JSONContent } from "@tiptap/core";
import type { SectionType } from "@/db/schema";
import type { CommentRecord } from "@/types/report";
import { parseAiFixCommentContent } from "@/lib/ai/suggestion-gating";
import { isRichTargetField } from "@/lib/ai/suggest-target-fields";
import { AI_AUTHOR_ID } from "@/lib/ai/constants";
import {
  extractMergeBlocks,
  operationsCoverWholeField,
  type FieldContent,
  type PlannedOperation,
} from "@/lib/suggestions/diff-plan";
import {
  mergeField,
  type MergeConflict,
  type ThreeWayMergeResult,
} from "@/lib/suggestions/three-way-merge";
import {
  extractFieldContent,
  readSuggestionRecord,
} from "@/lib/suggestions/suggestion-record";
import { resolveSuggestionFieldPath } from "@/lib/suggestions/resolve-suggestion-field-path";
import { setPlainTextFieldValue } from "@/lib/suggestions/plain-text-field-value";
import { setRichFieldValue } from "@/lib/suggestions/rich-field-value";
import { buildTrackedDiffDoc } from "@/lib/suggestions/tracked-diff";
import type { SuggestionKind } from "@/lib/tiptap/suggestion-marks";
import {
  collectPendingSuggestionMarkIds,
  injectSuggestionMarks,
} from "@/lib/tiptap/suggestion-inject";
import type { InjectAttrs } from "@/lib/suggestions/locator";

export type ResolvedSuggestionMerge = {
  path: string;
  current: FieldContent;
  merge: ThreeWayMergeResult | null;
  wholeField: boolean;
  operations: PlannedOperation[];
  conflicts: MergeConflict[];
};

export function resolveSuggestionMerge(args: {
  section: SectionType;
  comment: CommentRecord;
  sectionContent: Record<string, unknown>;
  fieldContentPath?: string;
  /** Apply anyway: the card's version wins where its text changed. */
  force?: boolean;
}): ResolvedSuggestionMerge {
  const path = resolveSuggestionFieldPath(
    args.section,
    args.comment.contentPath,
    args.fieldContentPath ?? args.comment.contentPath ?? "narrative"
  );
  const current = extractFieldContent(
    args.sectionContent,
    args.section,
    path
  );
  const record = readSuggestionRecord(args.comment.content);
  if (!record) {
    return {
      path,
      current,
      merge: null,
      wholeField: args.comment.kind === "ai_redraft",
      operations: [],
      conflicts: [],
    };
  }
  // Table ops mutate the TipTap matrix directly. Running stored intent through
  // mergeField flattens cells into prose and drops fixed-schema columns.
  if (args.comment.kind === "ai_fix") {
    const payload = parseAiFixCommentContent(args.comment.content);
    if (payload.tableOperation || payload.drawingOperation) {
      return {
        path,
        current,
        merge: null,
        wholeField: false,
        operations: [],
        conflicts: [],
      };
    }
  }
  const merge = mergeField(record.base, current, record.intent, {
    conflictWinner: args.force ? "intent" : "current",
  });
  const blocks = extractMergeBlocks(current);
  const operations = merge.operations;
  const wholeField =
    args.comment.kind === "ai_redraft" ||
    operationsCoverWholeField(operations, blocks);
  return {
    path,
    current,
    merge,
    wholeField,
    operations,
    conflicts: merge.status === "conflict" ? merge.conflicts : [],
  };
}

export function writeMergedField(args: {
  sectionContent: Record<string, unknown>;
  section: SectionType;
  path: string;
  merged: FieldContent;
}): Record<string, unknown> {
  if (typeof args.merged === "string") {
    return setPlainTextFieldValue(args.sectionContent, args.path, args.merged);
  }
  if (isRichTargetField(args.section, args.path)) {
    return setRichFieldValue(args.sectionContent, args.path, args.merged);
  }
  return args.sectionContent;
}

export function injectMergePreview(args: {
  current: JSONContent;
  intent: JSONContent;
  operations: readonly PlannedOperation[];
  wholeField: boolean;
  attrs: InjectAttrs;
}): JSONContent {
  const rewrite =
    args.wholeField ||
    args.operations.some((op) => op.classification === "rewrite");
  if (rewrite || args.operations.length === 0) {
    return buildTrackedDiffDoc(args.current, args.intent, args.attrs);
  }
  let doc = args.current;
  for (const op of args.operations) {
    if (!op.deleteText && !op.insertText) continue;
    // Insert-only word hunks must not use insertText as the anchor — that
    // string is not in the live doc, so locate fails and the editor stays blank.
    if (op.kind !== "insert_block" && !op.deleteText) continue;
    const injected = injectSuggestionMarks(
      doc,
      op.kind === "insert_block"
        ? {
            anchorText: "",
            deleteText: "",
            insertText: op.insertText,
          }
        : {
            anchorText: op.deleteText,
            deleteText: op.deleteText,
            insertText: op.insertText,
          },
      { ...args.attrs, opIndex: op.opIndex }
    );
    if (injected.located) doc = injected.doc;
  }
  // Concatenated word hunks and insert-only edits often fail locate. Fall
  // back to a before/after so the card is never comment-only with a blank document.
  if (
    !collectPendingSuggestionMarkIds(doc, args.attrs.authorId).includes(
      args.attrs.id
    )
  ) {
    return buildTrackedDiffDoc(args.current, args.intent, args.attrs);
  }
  return doc;
}

/**
 * Persist a merged field as accepted tracked changes over the changed ranges
 * only. Earlier revisions in `current` stay as they are.
 */
export function persistMergedAsTrackedChange(args: {
  current: JSONContent;
  merged: JSONContent;
  commentId: string;
  createdAt: string;
  kind?: SuggestionKind;
}): JSONContent {
  return buildTrackedDiffDoc(args.current, args.merged, {
    id: args.commentId,
    authorId: AI_AUTHOR_ID,
    status: "accepted",
    createdAt: args.createdAt,
    kind: args.kind ?? "fix",
  });
}
