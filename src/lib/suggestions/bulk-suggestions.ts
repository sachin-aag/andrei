import type { DocumentType, SectionType } from "@/db/schema";
import type { CommentRecord, EvaluationRecord } from "@/types/report";
import type { SuggestionApplyMode } from "@/lib/document-types";
import {
  isChatIdentitySection,
  type ChatIdentityReport,
} from "@/lib/ai/chat/identity";
import {
  acceptSuggestion,
  applySuggestionToContent,
  type IdentityApplyPatch,
  patchSection,
  stripSuggestionFromContent,
} from "@/lib/suggestions/accept-suggestion";
import { applyIdentityPatchToReport } from "@/lib/suggestions/identity-suggestion";
import { patchCommentStatuses } from "@/lib/suggestions/persist-comment-status";
import { partitionBulkApplies } from "@/lib/suggestions/suggestion-overlap";
import {
  findSupersededSuggestions,
  resolutionReasonSupersededBy,
  tableOpSupersedes,
  withResolutionReason,
} from "@/lib/suggestions/supersession";
import {
  sectionOrderWithOpenSuggestions,
  sortedOpenSuggestionsForSection,
} from "@/lib/ai/suggestion-gating";
import {
  findOpenBlockPair,
  sortCommentsForPairedApply,
} from "@/lib/suggestions/same-turn-block-pair";
import {
  cascadeFilledTableCaptionsInSections,
  documentContentsFromReportState,
  relatedSectionContentsAfterCascade,
} from "@/lib/suggestions/document-table-number";
import { getWorkspaceSections } from "@/lib/document-types";
import type { DocumentTableContent } from "@/lib/suggestions/table-operation";

export type BulkSuggestionResult = {
  appliedIds: string[];
  skippedIds: string[];
  /** Left open: the text they were written for changed earlier in the batch. */
  conflictedIds?: string[];
  failedIds: string[];
  dismissedIds: string[];
  dismissedContent: Record<string, string>;
  nextSection: Record<string, unknown>;
  relatedSections?: Partial<Record<SectionType, Record<string, unknown>>>;
};

export type ReportBulkSuggestionResult = {
  appliedIds: string[];
  skippedIds: string[];
  conflictedIds: string[];
  failedIds: string[];
  dismissedIds: string[];
  dismissedContent: Record<string, string>;
  /** Sections whose content actually changed, in the order they were run. */
  changedSections: SectionType[];
};

type ReportBulkArgs = {
  reportId: string;
  sectionOrder: readonly SectionType[];
  comments: readonly CommentRecord[];
  evaluations: readonly EvaluationRecord[];
  sectionContentFor: (section: SectionType) => Record<string, unknown> | undefined;
  documentType?: DocumentType;
  /** Called before a section's batch so the caller can pause its auto-save. */
  onSectionStart?: (section: SectionType, firstCommentId: string) => void;
  /** Called with the section's next content before persist, so the editor can
   *  show applied wording during the PATCH. Also called with the original on
   *  save failure so the caller can revert. */
  onSectionSettled?: (
    section: SectionType,
    nextSection: Record<string, unknown>
  ) => void;
  /** Always called once a section's batch is over, including on failure. */
  onSectionEnd?: (section: SectionType) => void;
  /** Live cover/header scalars — required to apply an identity card. */
  identityCurrent?: ChatIdentityReport;
  /** Called after a header identity PATCH so later sections see the new scalars. */
  onIdentitySettled?: (next: IdentityApplyPatch) => void;
};

function appliedCommentThatSupersedesTableOp(
  appliedComments: readonly CommentRecord[],
  leftover: CommentRecord
): CommentRecord | undefined {
  return appliedComments.find((applied) => tableOpSupersedes(applied, leftover));
}

function applyOneInMemory(args: {
  section: SectionType;
  comment: CommentRecord;
  sectionContent: Record<string, unknown>;
  applyMode?: SuggestionApplyMode;
  applied: Set<string>;
  appliedIds: string[];
  appliedComments: CommentRecord[];
  skippedIds: string[];
  conflictedIds: string[];
  dismissedIds: string[];
  supersededById: Map<string, string>;
  alreadyPresentIds: Set<string>;
  ignorePlaceBeforePairedBlock?: boolean;
  documentContents?: readonly DocumentTableContent[];
}): Record<string, unknown> {
  if (args.applied.has(args.comment.id)) return args.sectionContent;
  args.applied.add(args.comment.id);
  const result = applySuggestionToContent({
    section: args.section,
    comment: args.comment,
    sectionContent: args.sectionContent,
    applyMode: args.applyMode,
    ignorePlaceBeforePairedBlock: args.ignorePlaceBeforePairedBlock,
    documentContents: args.documentContents,
  });
  if (!result.ok) {
    if (result.reason === "conflict") {
      args.conflictedIds.push(args.comment.id);
      return args.sectionContent;
    }
    if (result.reason === "noop") {
      args.dismissedIds.push(args.comment.id);
      args.alreadyPresentIds.add(args.comment.id);
      return args.sectionContent;
    }
    const supersededBy = appliedCommentThatSupersedesTableOp(
      args.appliedComments,
      args.comment
    );
    if (supersededBy) {
      args.dismissedIds.push(args.comment.id);
      args.supersededById.set(args.comment.id, supersededBy.id);
      return args.sectionContent;
    }
    args.skippedIds.push(args.comment.id);
    return args.sectionContent;
  }
  args.appliedIds.push(args.comment.id);
  args.appliedComments.push(args.comment);
  return result.nextSection;
}

/**
 * Apply every remaining open suggestion. Non-overlapping edits are applied as
 * one in-memory batch. Overlapping edits in the same field are applied
 * recursively (each locate runs against the doc after the previous apply).
 * Locate failures are skipped. The section is PATCHed once; comment statuses
 * flip in parallel. A save failure fails every locatable apply in the section.
 */
export async function acceptAllSuggestions(args: {
  reportId: string;
  section: SectionType;
  comments: readonly CommentRecord[];
  sectionContent: Record<string, unknown>;
  applyMode?: SuggestionApplyMode;
  /** Fired with in-memory applied content before the section PATCH. */
  onPreview?: (nextSection: Record<string, unknown>) => void;
  /** Caption cascade on later tables — persist + paint those sections too. */
  onRelatedSectionSettled?: (
    section: SectionType,
    nextSection: Record<string, unknown>
  ) => void;
  documentType?: DocumentType;
  allSectionContent?: Readonly<Partial<Record<string, unknown>>>;
  tableNumberComments?: readonly CommentRecord[];
  identityCurrent?: ChatIdentityReport;
  onIdentitySettled?: (next: IdentityApplyPatch) => void;
}): Promise<BulkSuggestionResult> {
  if (isChatIdentitySection(args.section)) {
    return acceptAllIdentitySuggestions(args);
  }
  const partition = partitionBulkApplies({
    section: args.section,
    comments: args.comments,
    sectionContent: args.sectionContent,
  });
  const supersededPairs = findSupersededSuggestions({
    section: args.section,
    comments: args.comments,
    sectionContent: args.sectionContent,
  });
  const supersededIds = new Set(supersededPairs.map((pair) => pair.supersededId));
  const supersededById = new Map(
    supersededPairs.map((pair) => [pair.supersededId, pair.supersededBy])
  );

  let current = args.sectionContent;
  const appliedIds: string[] = [];
  const appliedComments: CommentRecord[] = [];
  const dismissedIds: string[] = [...supersededIds];
  const alreadyPresentIds = new Set<string>();
  // Leave unlocatable leftovers open. Dismissing them is a silent failure;
  // the toast reports the skip and the card stays so the engineer can act.
  const skippedIds: string[] = partition.unlocatableIds.filter(
    (id) => !supersededIds.has(id)
  );
  const conflictedIds: string[] = [];
  const applied = new Set<string>([
    ...partition.unlocatableIds,
    ...supersededIds,
  ]);
  const overlappingIds = new Set(
    partition.overlapping.flatMap((group) => group.map((c) => c.id))
  );

  const contentsFor = (
    commentId: string,
    sectionContent: Record<string, unknown>
  ) =>
    args.documentType
      ? documentContentsFromReportState({
          documentType: args.documentType,
          sections: {
            ...args.allSectionContent,
            [args.section]: sectionContent,
          },
          comments: args.tableNumberComments ?? args.comments,
          exceptCommentId: commentId,
        })
      : undefined;

  const applyArgs = {
    section: args.section,
    applyMode: args.applyMode,
    applied,
    appliedIds,
    appliedComments,
    skippedIds,
    conflictedIds,
    dismissedIds,
    supersededById,
    alreadyPresentIds,
  };

  for (const comment of args.comments) {
    if (applied.has(comment.id)) continue;
    if (overlappingIds.has(comment.id)) {
      const cluster = partition.overlapping.find((group) =>
        group.some((c) => c.id === comment.id)
      );
      if (!cluster) continue;
      const ordered = sortCommentsForPairedApply(cluster);
      const clusterIds = new Set(ordered.map((member) => member.id));
      for (const member of ordered) {
        if (supersededIds.has(member.id)) continue;
        current = applyOneInMemory({
          ...applyArgs,
          comment: member,
          sectionContent: current,
          ignorePlaceBeforePairedBlock: (() => {
            const pair = findOpenBlockPair(member, ordered);
            return Boolean(
              pair &&
                pair.leadIn.id === member.id &&
                pair.block.id !== member.id &&
                clusterIds.has(pair.block.id)
            );
          })(),
          documentContents: contentsFor(member.id, current),
        });
      }
      continue;
    }
    current = applyOneInMemory({
      ...applyArgs,
      comment,
      sectionContent: current,
      documentContents: contentsFor(comment.id, current),
    });
  }

  // First-pass locate runs against the original doc. A later apply can make
  // a leftover unique (or create the table/anchor it needs). Retry those
  // once the in-memory doc has moved — otherwise Apply all leaves 3 of 10
  // open, and accepting the remainder writes then re-injects them.
  const commentByIdForRetry = new Map(args.comments.map((row) => [row.id, row]));
  let retryProgressed = skippedIds.length > 0;
  while (retryProgressed) {
    retryProgressed = false;
    for (const id of [...skippedIds]) {
      if (supersededIds.has(id) || alreadyPresentIds.has(id)) continue;
      const leftover = commentByIdForRetry.get(id);
      if (!leftover) continue;
      applied.delete(id);
      const skipAt = skippedIds.indexOf(id);
      if (skipAt >= 0) skippedIds.splice(skipAt, 1);
      const beforeApplied = appliedIds.length;
      current = applyOneInMemory({
        ...applyArgs,
        comment: leftover,
        sectionContent: current,
        documentContents: contentsFor(leftover.id, current),
      });
      if (appliedIds.length > beforeApplied) {
        retryProgressed = true;
      }
    }
  }

  if (
    appliedIds.length === 0 &&
    dismissedIds.length === 0 &&
    skippedIds.length === 0
  ) {
    return {
      appliedIds,
      skippedIds,
      conflictedIds,
      failedIds: [],
      dismissedIds,
      dismissedContent: {},
      nextSection: current,
    };
  }

  let relatedSections: Partial<Record<SectionType, Record<string, unknown>>> =
    {};
  if (appliedIds.length > 0 && args.documentType) {
    const cascaded = cascadeFilledTableCaptionsInSections({
      documentType: args.documentType,
      sections: {
        ...args.allSectionContent,
        [args.section]: current,
      },
    });
    const primary = cascaded.sections[args.section];
    if (primary && typeof primary === "object") {
      current = primary as Record<string, unknown>;
    }
    relatedSections = relatedSectionContentsAfterCascade({
      primarySection: args.section,
      changedSections: cascaded.changedSections,
      sections: cascaded.sections,
    });
  }

  // Push the applied wording into the editor before the network round-trip
  // so insert text does not vanish while the section PATCH is in flight.
  if (appliedIds.length > 0) {
    args.onPreview?.(current);
    for (const [section, content] of Object.entries(relatedSections)) {
      if (!content) continue;
      args.onRelatedSectionSettled?.(section as SectionType, content);
    }

    try {
      await patchSection(args.reportId, args.section, current);
      for (const [section, content] of Object.entries(relatedSections)) {
        if (!content) continue;
        await patchSection(args.reportId, section as SectionType, content);
      }
    } catch {
      args.onPreview?.(args.sectionContent);
      for (const section of Object.keys(relatedSections)) {
        const original = args.allSectionContent?.[section];
        if (original && typeof original === "object") {
          args.onRelatedSectionSettled?.(
            section as SectionType,
            original as Record<string, unknown>
          );
        }
      }
      return {
        appliedIds: [],
        skippedIds,
        conflictedIds,
        failedIds: appliedIds,
        dismissedIds: [],
        dismissedContent: {},
        nextSection: args.sectionContent,
      };
    }
  }

  const { failedIds } = await patchCommentStatuses(
    args.reportId,
    appliedIds,
    "resolved"
  );
  const commentById = new Map(args.comments.map((c) => [c.id, c]));
  const dismissContent: Record<string, string> = {};
  for (const id of dismissedIds) {
    const row = commentById.get(id);
    if (!row) continue;
    if (alreadyPresentIds.has(id)) {
      dismissContent[id] = withResolutionReason(row.content, "already_present");
      continue;
    }
    const by = supersededById.get(id);
    if (!by) continue;
    dismissContent[id] = withResolutionReason(
      row.content,
      resolutionReasonSupersededBy(by)
    );
  }
  if (dismissedIds.length > 0) {
    await patchCommentStatuses(
      args.reportId,
      dismissedIds,
      "dismissed",
      dismissContent
    );
  }
  const failed = new Set(failedIds);
  return {
    appliedIds: appliedIds.filter((id) => !failed.has(id)),
    skippedIds,
    conflictedIds,
    failedIds,
    dismissedIds,
    dismissedContent: dismissContent,
    nextSection: current,
    relatedSections,
  };
}

export async function dismissAllSuggestions(args: {
  reportId: string;
  section: SectionType;
  comments: readonly CommentRecord[];
  sectionContent: Record<string, unknown>;
  onPreview?: (nextSection: Record<string, unknown>) => void;
}): Promise<BulkSuggestionResult> {
  if (isChatIdentitySection(args.section)) {
    return dismissAllIdentitySuggestions(args);
  }
  let current = args.sectionContent;
  let changed = false;
  const candidateIds = args.comments.map((c) => c.id);

  for (const comment of args.comments) {
    const next = stripSuggestionFromContent({
      section: args.section,
      comment,
      sectionContent: current,
    });
    if (next) {
      current = next;
      changed = true;
    }
  }

  if (changed) {
    args.onPreview?.(current);
    try {
      await patchSection(args.reportId, args.section, current);
    } catch {
      args.onPreview?.(args.sectionContent);
      return {
        appliedIds: [],
        skippedIds: [],
        failedIds: candidateIds,
        dismissedIds: [],
        dismissedContent: {},
        nextSection: args.sectionContent,
      };
    }
  }

  const { failedIds } = await patchCommentStatuses(
    args.reportId,
    candidateIds,
    "dismissed"
  );
  const failed = new Set(failedIds);
  return {
    appliedIds: candidateIds.filter((id) => !failed.has(id)),
    skippedIds: [],
    failedIds,
    dismissedIds: [],
    dismissedContent: {},
    nextSection: current,
  };
}

export function shouldShowSuggestionBulkActions(queueTotal: number): boolean {
  return queueTotal >= 1;
}

async function acceptAllIdentitySuggestions(args: {
  reportId: string;
  section: SectionType;
  comments: readonly CommentRecord[];
  documentType?: DocumentType;
  identityCurrent?: ChatIdentityReport;
  onIdentitySettled?: (next: IdentityApplyPatch) => void;
}): Promise<BulkSuggestionResult> {
  const appliedIds: string[] = [];
  const skippedIds: string[] = [];
  const failedIds: string[] = [];
  const dismissedIds: string[] = [];
  const dismissedContent: Record<string, string> = {};
  if (!args.documentType || !args.identityCurrent) {
    return {
      appliedIds,
      skippedIds: args.comments.map((comment) => comment.id),
      failedIds,
      dismissedIds,
      dismissedContent,
      nextSection: {},
    };
  }
  let live = args.identityCurrent;
  for (const comment of args.comments) {
    const result = await acceptSuggestion({
      reportId: args.reportId,
      section: args.section,
      comment,
      sectionContent: {},
      documentType: args.documentType,
      identityCurrent: live,
    });
    if (!result.ok) {
      if (result.reason === "duplicate_document_no") {
        skippedIds.push(comment.id);
      } else {
        failedIds.push(comment.id);
      }
      continue;
    }
    const selfDismissed = result.dismissed.find((row) => row.id === comment.id);
    if (selfDismissed) {
      dismissedIds.push(comment.id);
      dismissedContent[comment.id] = selfDismissed.content;
      continue;
    }
    appliedIds.push(comment.id);
    if (result.nextIdentity) {
      live = applyIdentityPatchToReport(
        {
          documentNo: live.documentNo,
          date:
            typeof live.date === "string"
              ? live.date
              : live.date.toISOString(),
          metadata: live.metadata ?? {},
        },
        result.nextIdentity
      );
      args.onIdentitySettled?.(result.nextIdentity);
    }
  }
  return {
    appliedIds,
    skippedIds,
    failedIds,
    dismissedIds,
    dismissedContent,
    nextSection: {},
  };
}

async function dismissAllIdentitySuggestions(args: {
  reportId: string;
  comments: readonly CommentRecord[];
}): Promise<BulkSuggestionResult> {
  const candidateIds = args.comments.map((comment) => comment.id);
  const { failedIds } = await patchCommentStatuses(
    args.reportId,
    candidateIds,
    "dismissed"
  );
  const failed = new Set(failedIds);
  return {
    appliedIds: candidateIds.filter((id) => !failed.has(id)),
    skippedIds: [],
    failedIds,
    dismissedIds: [],
    dismissedContent: {},
    nextSection: {},
  };
}

/**
 * Per-section queues in document order, skipping sections with nothing open.
 * Each section keeps its own severity ordering.
 */
export function reportSuggestionQueues(
  sectionOrder: readonly SectionType[],
  comments: readonly CommentRecord[],
  evaluations: readonly EvaluationRecord[]
): { section: SectionType; comments: CommentRecord[] }[] {
  const queues: { section: SectionType; comments: CommentRecord[] }[] = [];
  for (const section of sectionOrderWithOpenSuggestions(
    sectionOrder,
    comments
  )) {
    const open = sortedOpenSuggestionsForSection(
      section,
      [...comments],
      [...evaluations]
    );
    if (open.length > 0) queues.push({ section, comments: open });
  }
  return queues;
}

/**
 * Apply every open suggestion in the whole document, section by section in
 * document order. A save failure aborts that section only — the remaining
 * sections are independent content and still get their turn.
 */
export async function acceptAllSuggestionsInReport(
  args: ReportBulkArgs & { applyMode?: SuggestionApplyMode }
): Promise<ReportBulkSuggestionResult> {
  return runReportBulk(args, (queue, sectionContent, onPreview, live) =>
    acceptAllSuggestions({
      reportId: args.reportId,
      section: queue.section,
      comments: queue.comments,
      sectionContent,
      applyMode: args.applyMode,
      onPreview,
      onRelatedSectionSettled: (section, next) => {
        live[section] = next;
        args.onSectionSettled?.(section, next);
      },
      documentType: args.documentType,
      allSectionContent: live,
      tableNumberComments: args.comments,
      identityCurrent: args.identityCurrent,
      onIdentitySettled: args.onIdentitySettled,
    })
  );
}

export async function dismissAllSuggestionsInReport(
  args: ReportBulkArgs
): Promise<ReportBulkSuggestionResult> {
  return runReportBulk(args, (queue, sectionContent, onPreview) =>
    dismissAllSuggestions({
      reportId: args.reportId,
      section: queue.section,
      comments: queue.comments,
      sectionContent,
      onPreview,
    })
  );
}

async function runReportBulk(
  args: ReportBulkArgs,
  runSection: (
    queue: { section: SectionType; comments: CommentRecord[] },
    sectionContent: Record<string, unknown>,
    onPreview: (nextSection: Record<string, unknown>) => void,
    live: Partial<Record<string, unknown>>
  ) => Promise<BulkSuggestionResult>
): Promise<ReportBulkSuggestionResult> {
  const appliedIds: string[] = [];
  const skippedIds: string[] = [];
  const conflictedIds: string[] = [];
  const failedIds: string[] = [];
  const dismissedIds: string[] = [];
  const dismissedContent: Record<string, string> = {};
  const changedSections: SectionType[] = [];

  const live: Partial<Record<string, unknown>> = {};
  if (args.documentType) {
    for (const section of getWorkspaceSections(args.documentType, {
      liveSectionKeys: args.sectionOrder,
    })) {
      const content = args.sectionContentFor(section.key);
      if (content) live[section.key] = content;
    }
  }

  const queues = reportSuggestionQueues(
    args.sectionOrder,
    args.comments,
    args.evaluations
  );

  for (const queue of queues) {
    const sectionContent = isChatIdentitySection(queue.section)
      ? (args.sectionContentFor(queue.section) ?? {})
      : args.sectionContentFor(queue.section);
    if (!sectionContent) {
      skippedIds.push(...queue.comments.map((c) => c.id));
      continue;
    }
    live[queue.section] = sectionContent;

    args.onSectionStart?.(queue.section, queue.comments[0].id);
    try {
      const result = await runSection(
        queue,
        sectionContent,
        (next) => {
          live[queue.section] = next;
          args.onSectionSettled?.(queue.section, next);
        },
        live
      );

      appliedIds.push(...result.appliedIds);
      skippedIds.push(...result.skippedIds);
      conflictedIds.push(...(result.conflictedIds ?? []));
      failedIds.push(...result.failedIds);
      dismissedIds.push(...result.dismissedIds);
      Object.assign(dismissedContent, result.dismissedContent);
      if (result.appliedIds.length > 0) {
        changedSections.push(queue.section);
      }
      for (const section of Object.keys(result.relatedSections ?? {})) {
        if (!changedSections.includes(section as SectionType)) {
          changedSections.push(section as SectionType);
        }
      }
    } finally {
      args.onSectionEnd?.(queue.section);
    }
  }

  return {
    appliedIds,
    skippedIds,
    conflictedIds,
    failedIds,
    dismissedIds,
    dismissedContent,
    changedSections,
  };
}

export function formatBulkApplyToast(
  applied: number,
  skipped: number,
  dismissed = 0,
  conflicted = 0
): string {
  if (applied === 0 && skipped === 0 && dismissed === 0 && conflicted === 0) {
    return "No suggestions to apply.";
  }
  const conflictText =
    conflicted === 1
      ? "1 was left open because its text changed: review it on the card"
      : `${conflicted} were left open because their text changed: review them on the cards`;
  if (applied === 0) {
    if (dismissed > 0 && skipped === 0 && conflicted === 0) {
      return dismissed === 1
        ? "1 suggestion was already replaced and was dismissed."
        : `${dismissed} suggestions were already replaced and were dismissed.`;
    }
    if (conflicted > 0 && skipped === 0) {
      return conflicted === 1
        ? "The text this suggestion was written for has changed. Review it on the card."
        : `The text ${conflicted} suggestions were written for has changed. Review them on the cards.`;
    }
    return skipped === 1
      ? "This suggestion no longer fits. Dismiss it or run Suggest fixes again."
      : "None of these suggestions could be applied. Dismiss them or run Suggest fixes again.";
  }
  const appliedText =
    applied === 1 ? "Applied 1 suggestion" : `Applied ${applied} suggestions`;
  const extras: string[] = [];
  if (dismissed > 0) {
    extras.push(
      dismissed === 1
        ? "1 replaced by it was dismissed"
        : `${dismissed} replaced by them were dismissed`
    );
  }
  if (conflicted > 0) extras.push(conflictText);
  if (skipped > 0) {
    extras.push(
      skipped === 1
        ? "1 no longer fits and was left open"
        : `${skipped} no longer fit and were left open`
    );
  }
  if (extras.length === 0) return appliedText;
  return `${appliedText}. ${extras.join(". ")}.`;
}

export function formatBulkDismissToast(
  dismissed: number,
  failed: number
): string {
  if (dismissed === 0 && failed === 0) return "No suggestions to dismiss.";
  if (dismissed === 0) {
    return failed === 1
      ? "Could not dismiss this suggestion."
      : "Could not dismiss these suggestions.";
  }
  const dismissedText =
    dismissed === 1
      ? "Dismissed 1 suggestion"
      : `Dismissed ${dismissed} suggestions`;
  if (failed === 0) return dismissedText;
  return failed === 1
    ? `${dismissedText}. 1 could not be updated.`
    : `${dismissedText}. ${failed} could not be updated.`;
}
