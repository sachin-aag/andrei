"use client";

import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { ArrowDown, Check, ChevronDown, ChevronRight, Info, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import {
  useReportComments,
  useReportData,
  useReportEvaluations,
  useReportSections,
} from "@/providers/report-provider";
import { useReportAttachments } from "@/providers/report-attachments-provider";
import { useUserDirectory } from "@/providers/user-directory-provider";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import {
  STATUS_COLOR,
  STATUS_TEXT_COLOR,
  effectiveStatus,
  suggestionCardSectionKeys,
} from "@/lib/ai/criteria-view";
import {
  countOpenAiSuggestions,
  nextOpenSuggestionAfterResolve,
  parseAiFixCommentContent,
  parseAiRedraftCommentContent,
  sectionOrderWithOpenSuggestions,
  type ParsedAiFixPayload,
  type ParsedAiRedraftPayload,
} from "@/lib/ai/suggestion-gating";
import type { ClaimProvenance } from "@/lib/ai/chat/claim-facts";
import {
  getDocumentType,
  resolveSection,
  suggestionApplyModeFor,
} from "@/lib/document-types";
import { formatChartProvenance } from "@/lib/charts/chart-spec";
import { drawingPreviewSummary } from "@/lib/drawings/overlay";
import {
  afterPaint,
  delay,
  SUGGESTION_APPLY_SETTLE_MS,
  SUGGESTION_CARD_ENTER_MS,
  SUGGESTION_CARD_EXIT_MS,
  SUGGESTION_INLINE_REVEAL_DELAY_MS,
  SUGGESTION_NEXT_PREVIEW_DELAY_MS,
  waitForAnimation,
} from "@/lib/suggestions/apply-transition";
import {
  acceptSuggestion,
  applyRelatedSectionUpdates,
  dismissSuggestion,
  CommentPersistError,
  IdentityDuplicateError,
  PLACEHOLDER_CONFLICT_MESSAGE,
  SectionPersistError,
} from "@/lib/suggestions/accept-suggestion";
import {
  applyIdentityPatchToReport,
  identityCurrentFromReport,
  isIdentitySuggestion,
} from "@/lib/suggestions/identity-suggestion";
import {
  formatSupersedesBadge,
  supersededSuggestionIdsFromContent,
  suggestionsSupersededBy,
} from "@/lib/suggestions/supersession";
import {
  isSuggestionTargetInViewport,
  measureSuggestionGutterParkCenterY,
  scrollToSuggestionComment,
} from "@/lib/suggestions/navigate-suggestion";
import { useReviewGutterColumnPainted } from "./review-gutter-painted";
import { showDocumentSuggestionCard } from "./show-document-suggestion-card";
import {
  countStaleOpenSuggestions,
  preferredOpenSuggestion,
  suggestionStaleMessage,
  validateSuggestionLocate,
  type SuggestionValidation,
} from "@/lib/suggestions/validate-suggestion";
import { summarizeTableOperation } from "@/lib/suggestions/table-operation";
import type { CommentRecord, EvaluationRecord } from "@/types/report";
import type { SectionType } from "@/db/schema";

type CardPhase =
  | "steady"
  | "applying"
  | "applied"
  | "preparing-next";
type QueueTransition = null | "exit" | "enter";
type QueueAdvanceOutcome = "bridge" | "advanced";

const LOCATABLE_VALIDATION: SuggestionValidation = {
  locateStatus: "locatable",
  documentChanged: false,
  canApply: true,
  canPreview: true,
};

type FrozenCardBase = {
  comment: CommentRecord;
  linkedEval: EvaluationRecord | undefined;
  queueIndex: number;
  queueTotal: number;
};

export type FrozenCard = FrozenCardBase &
  (
    | { kind: "fix"; payload: ParsedAiFixPayload }
    | { kind: "redraft"; redraft: ParsedAiRedraftPayload }
  );

/** Compact enough that Apply + Dismiss stay on one row at REVIEW_GUTTER_MIN_PX. */
const SUGGESTION_ACTION_ROW_CLASS =
  "flex flex-nowrap items-center gap-1.5 pt-1";
const SUGGESTION_ACTION_BUTTON_CLASS =
  "h-6 min-w-0 shrink-0 px-2 text-[11px] gap-1 [&_svg]:size-3";

function buildFrozenCard(
  comment: CommentRecord,
  evaluations: EvaluationRecord[],
  queueIndex: number,
  queueTotal: number
): FrozenCard {
  const base: FrozenCardBase = {
    comment,
    linkedEval: comment.evaluationId
      ? evaluations.find((e) => e.id === comment.evaluationId)
      : undefined,
    queueIndex,
    queueTotal,
  };
  if (comment.kind === "ai_redraft") {
    return { ...base, kind: "redraft", redraft: parseAiRedraftCommentContent(comment.content) };
  }
  const payload = parseAiFixCommentContent(comment.content);
  return {
    ...base,
    kind: "fix",
    payload,
  };
}

function TraceabilityInfoTooltip({ children }: { children: React.ReactNode }) {
  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            className="inline-flex items-center text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors"
            aria-label="More information"
          >
            <Info className="size-3" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-[18rem]">
          {children}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function SuggestionTraceability({
  provenance,
}: {
  provenance: ClaimProvenance;
}) {
  const [expanded, setExpanded] = useState(false);

  const verified = provenance.claims.filter((c) => c.status === "verified").length;
  const unsourced = provenance.claims.filter((c) => c.status === "unsourced").length;
  const movedClaims = provenance.claims.filter((c) => c.status === "citation_moved");
  const moved = movedClaims.length;

  const computedTitles = [
    ...new Set(
      provenance.claims.flatMap((claim) => {
        const analysis = claim.analysis?.title?.trim();
        if (analysis) return [analysis];
        const expression = claim.calculation?.expression?.trim();
        if (expression) return [`calculate (${expression})`];
        return [];
      })
    ),
  ];

  return (
    <div
      className="text-xs text-[var(--muted-foreground)] border-t border-[var(--border)] pt-2 space-y-1.5"
      data-testid="suggestion-traceability"
    >
      <p className="font-medium text-[var(--foreground)]">Traceability</p>

      <div className="space-y-1">
        {verified > 0 && (
          <span
            className="inline-flex items-center gap-1"
            data-testid="suggestion-traceability-verified"
          >
            <span className="text-emerald-700">
              {verified} {verified === 1 ? "value" : "values"} verified
            </span>
            <TraceabilityInfoTooltip>
              <span>
                {verified} {verified === 1 ? "number, date, or ID was" : "numbers, dates, and IDs were"} found
                on the cited page in the attachments.
              </span>
            </TraceabilityInfoTooltip>
          </span>
        )}

        {unsourced > 0 && (
          <p
            className="text-amber-700"
            data-testid="suggestion-traceability-unsourced"
          >
            {unsourced} {unsourced === 1 ? "value" : "values"} could not be verified
          </p>
        )}

        {moved > 0 && (
          <div data-testid="suggestion-traceability-corrected">
            <div className="flex items-center gap-1">
              <button
                type="button"
                className="inline-flex items-center gap-0.5 text-left hover:underline underline-offset-2"
                onClick={() => setExpanded(!expanded)}
                aria-expanded={expanded}
                data-testid="suggestion-traceability-corrected-toggle"
              >
                {expanded ? (
                  <ChevronDown className="size-3 shrink-0" />
                ) : (
                  <ChevronRight className="size-3 shrink-0" />
                )}
                <span>
                  {moved} page {moved === 1 ? "reference" : "references"} auto-corrected
                </span>
              </button>
              <TraceabilityInfoTooltip>
                <span>
                  {moved} {moved === 1 ? "value was" : "values were"} found on a different page than
                  originally cited. Andrei automatically corrected the page reference.
                </span>
              </TraceabilityInfoTooltip>
            </div>

            {expanded && movedClaims.length > 0 && (
              <ul
                className="mt-1.5 ml-3.5 space-y-1 text-[11px]"
                data-testid="suggestion-traceability-corrected-list"
              >
                {movedClaims.map((claim, index) => {
                  const oldPage = claim.cited
                    ? `${claim.cited.filename}, p. ${claim.cited.page}`
                    : "unknown";
                  const newPage = claim.source
                    ? `${claim.source.filename}, p. ${claim.source.page}`
                    : "unknown";
                  return (
                    <li key={index} className="leading-snug">
                      <span className="font-medium text-[var(--foreground)]">
                        {claim.text}
                      </span>
                      <span className="text-[var(--muted-foreground)]">
                        : {oldPage} → {newPage}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>

      {computedTitles.length > 0 && (
        <p data-testid="suggestion-traceability-computed">
          Computed by {computedTitles.join(", ")}
        </p>
      )}
    </div>
  );
}

function figureChangeSummary(payload: ParsedAiFixPayload): string | null {
  if (payload.drawingOperation) {
    return drawingPreviewSummary(payload.drawingOperation.drawing);
  }
  const insert = payload.insertImage;
  const remove = payload.removeImage;
  if (!insert && !remove) return null;
  if (insert && remove && insert.src === remove.src) {
    return insert.alt?.trim() || null;
  }
  if (insert) {
    const bits = [
      insert.alt?.trim() || null,
      insert.chartSpec ? formatChartProvenance(insert.chartSpec) : null,
    ].filter((bit): bit is string => Boolean(bit));
    return bits.length > 0 ? bits.join(". ") : null;
  }
  return remove?.alt?.trim() || null;
}

const RESOLVE_HINT =
  "Only the report author or a manager can act on suggestions.";

export function SuggestionCardFace({
  card,
  phase,
  showActions,
  pending,
  validation,
  queueStaleHint,
  canResolve,
  supersedesBadge,
  onAccept,
  onDismiss,
}: {
  card: FrozenCard;
  phase: CardPhase;
  showActions: boolean;
  pending: boolean;
  validation: SuggestionValidation;
  queueStaleHint: string | null;
  canResolve: boolean;
  supersedesBadge?: string;
  onAccept: () => void;
  onDismiss: () => void;
}) {
  const { openDocument } = useReportAttachments();
  const { linkedEval, queueIndex, queueTotal } = card;
  const eff = linkedEval ? effectiveStatus(linkedEval) : "not_evaluated";
  const reasoning = card.kind === "fix" ? card.payload.reasoning : card.redraft.reasoning;
  const evidenceSources =
    card.kind === "fix" ? (card.payload.evidenceSources ?? []) : [];
  const claimProvenance =
    card.kind === "fix"
      ? card.payload.claimProvenance
      : card.redraft.claimProvenance;
  const figureSummary =
    card.kind === "fix" ? figureChangeSummary(card.payload) : null;

  const statusLine =
    phase === "applying"
      ? queueTotal > 1
        ? "Applying this change to the document…"
        : "Applying to document…"
      : phase === "applied"
        ? "Change applied — review the updated text"
        : phase === "preparing-next"
          ? `Preparing suggestion ${Math.min(queueIndex + 1, queueTotal)} of ${queueTotal}…`
          : null;

  return (
    <div
      className={cn(
        "rounded-md border border-violet-500/30 bg-[var(--card)] p-2.5 space-y-2",
        phase === "applied" && "suggestion-card-applied-glow"
      )}
    >
      <div
        className={cn(
          "flex items-center justify-between gap-2",
          phase !== "steady" && "opacity-85"
        )}
      >
        <span className="text-[10px] font-medium text-[var(--muted-foreground)] uppercase tracking-wide">
          {card.kind === "redraft"
            ? "Full draft"
            : card.kind === "fix" && card.payload.tableOperation
              ? "Table edit"
            : card.kind === "fix" && card.payload.drawingOperation
              ? "Figure annotation"
            : card.kind === "fix" &&
                card.payload.insertImage &&
                card.payload.removeImage &&
                card.payload.insertImage.src === card.payload.removeImage.src
              ? "Move figure"
              : card.kind === "fix" && card.payload.removeImage && !card.payload.insertImage
              ? "Remove figure"
              : card.kind === "fix" && card.payload.insertImage
                ? "Figure"
                : "Suggestion"}{" "}
          {queueIndex} of {queueTotal}
        </span>
        {linkedEval && (
          <span
            className={cn(
              "text-[10px] font-medium px-1.5 py-0.5 rounded flex items-center gap-1",
              STATUS_TEXT_COLOR[eff]
            )}
          >
            <span className={cn("size-1.5 rounded-full shrink-0", STATUS_COLOR[eff])} />
            {linkedEval.criterionLabel}
          </span>
        )}
      </div>

      {statusLine ? (
        <p className="text-[11px] suggestion-preview-insert font-medium flex items-center gap-1.5 px-1 py-0.5">
          {phase === "applying" ? (
            <Loader2 className="size-3 animate-spin shrink-0" />
          ) : (
            <Check className="size-3 shrink-0" />
          )}
          {statusLine}
        </p>
      ) : null}

      {phase === "steady" && !validation.canApply ? (
        <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200/80 rounded px-2 py-1.5 leading-snug">
          {suggestionStaleMessage(validation)}
        </p>
      ) : null}

      {phase === "steady" && validation.mergeStatus === "conflict" ? (
        <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200/80 rounded px-2 py-1.5 leading-snug">
          {suggestionStaleMessage(validation)}
        </p>
      ) : null}

      {phase === "steady" && queueStaleHint ? (
        <p className="text-[10px] text-[var(--muted-foreground)]">{queueStaleHint}</p>
      ) : null}

      {phase === "steady" && !canResolve ? (
        <p className="text-[10px] text-[var(--muted-foreground)]">{RESOLVE_HINT}</p>
      ) : null}

      {card.kind === "fix" && card.payload.tableOperation ? (
        <p
          className={cn(
            "text-xs leading-snug suggestion-preview-insert font-medium transition-opacity duration-300",
            phase !== "steady" && "opacity-70"
          )}
        >
          {summarizeTableOperation(card.payload.tableOperation)}
        </p>
      ) : null}

      {figureSummary ? (
        <p
          className={cn(
            "text-[11px] leading-snug text-[var(--muted-foreground)] transition-opacity duration-300",
            phase !== "steady" && "opacity-70"
          )}
        >
          {figureSummary}
        </p>
      ) : null}

      {card.kind === "redraft" ? (
        <div
          className={cn(
            "space-y-1 transition-opacity duration-300",
            phase !== "steady" && "opacity-70"
          )}
        >
          <p className="text-[10px] text-[var(--muted-foreground)]">
            Replaces the entire field
            {card.comment.contentPath ? ` (${card.comment.contentPath})` : ""}.
          </p>
          {phase === "steady" && validation.documentChanged ? (
            <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200/80 rounded px-2 py-1.5 leading-snug">
              The field changed after this draft was created — accepting will replace the
              current content.
            </p>
          ) : null}
        </div>
      ) : null}

      {showActions ? (
        <>
          {reasoning ? (
            <p
              className="text-[11px] text-[var(--muted-foreground)]"
              data-testid="suggestion-change-summary"
            >
              {reasoning}
            </p>
          ) : null}

          {claimProvenance && claimProvenance.claims.length > 0 ? (
            <SuggestionTraceability provenance={claimProvenance} />
          ) : null}

          {evidenceSources.length > 0 ? (
            <div className="text-[10px] text-[var(--muted-foreground)] border-t border-[var(--border)] pt-2 space-y-1">
              <p className="font-medium text-[var(--foreground)]">Sources</p>
              <ul className="space-y-1">
                {evidenceSources.map((source) => (
                  <li key={source.citationId}>
                    <button
                      type="button"
                      data-testid="citation-link"
                      className="citation-source text-left"
                      title={`Open ${source.filename}, p. ${source.pageNumber}`}
                      onClick={() =>
                        openDocument(
                          source.attachmentId,
                          source.pageNumber >= 1 ? source.pageNumber : 1
                        )
                      }
                    >
                      {source.filename}, p. {source.pageNumber}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {supersedesBadge ? (
            <p
              className="text-[11px] text-[var(--muted-foreground)]"
              data-testid="suggestion-supersedes-badge"
            >
              {supersedesBadge}
            </p>
          ) : null}

          <div className={SUGGESTION_ACTION_ROW_CLASS} data-testid="suggestion-action-row">
            <Button
              type="button"
              size="sm"
              className={SUGGESTION_ACTION_BUTTON_CLASS}
              disabled={pending || !canResolve || !validation.canApply}
              title={!canResolve ? RESOLVE_HINT : undefined}
              onClick={onAccept}
            >
              {pending ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
              Apply
              {validation.mergeStatus === "conflict" ? " compatible changes" : ""}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className={SUGGESTION_ACTION_BUTTON_CLASS}
              disabled={pending || !canResolve}
              title={!canResolve ? RESOLVE_HINT : undefined}
              onClick={onDismiss}
            >
              <X className="size-3" />
              Dismiss
            </Button>
          </div>
        </>
      ) : null}
    </div>
  );
}

/** Layer that runs exit animation after mount (double rAF). */
function ExitingSuggestionLayer({
  card,
  phase,
  exitRef,
}: {
  card: FrozenCard;
  phase: CardPhase;
  exitRef: RefObject<HTMLDivElement | null>;
}) {
  const [animateOut, setAnimateOut] = useState(false);

  useLayoutEffect(() => {
    let cancelled = false;
    void afterPaint().then(() => {
      if (!cancelled) setAnimateOut(true);
    });
    return () => {
      cancelled = true;
    };
  }, [card.comment.id]);

  return (
    <div
      ref={exitRef}
      className={cn(
        "suggestion-card-stack__exit",
        animateOut && "suggestion-card-animate-out"
      )}
    >
      <SuggestionCardFace
        card={card}
        phase={phase}
        showActions={false}
        pending
        validation={LOCATABLE_VALIDATION}
        queueStaleHint={null}
        canResolve={false}
        onAccept={() => {}}
        onDismiss={() => {}}
      />
    </div>
  );
}

export function suggestionQueueBridgeCopy(
  remainingTotal: number,
  nextSectionLabel: string | null
): string {
  if (nextSectionLabel) {
    return remainingTotal === 1
      ? `1 suggestion remaining in ${nextSectionLabel}.`
      : `${remainingTotal} suggestions remaining — next is in ${nextSectionLabel}.`;
  }
  return remainingTotal === 1
    ? "1 suggestion remaining farther in this section."
    : `${remainingTotal} suggestions remaining — next is farther in this section.`;
}

/** Parked handoff when the next suggestion is off-screen. */
export function SuggestionQueueBridgeCard({
  remainingTotal,
  nextSectionLabel = null,
  criterionLabel,
  pending,
  onGo,
  onDismiss,
}: {
  remainingTotal: number;
  nextSectionLabel?: string | null;
  criterionLabel?: string;
  pending: boolean;
  onGo: () => void;
  onDismiss: () => void;
}) {
  const goRef = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    goRef.current?.focus();
  }, []);

  return (
    <div className="sticky top-3 z-20 rounded-md border border-violet-500/30 bg-[var(--card)] p-2.5 space-y-2 shadow-md">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-medium text-[var(--muted-foreground)] uppercase tracking-wide">
          Next suggestion
        </span>
        {criterionLabel ? (
          <span className="text-[10px] font-medium text-[var(--muted-foreground)] truncate">
            {criterionLabel}
          </span>
        ) : null}
      </div>
      <p className="text-xs leading-snug text-[var(--foreground)]">
        {suggestionQueueBridgeCopy(remainingTotal, nextSectionLabel)}
      </p>
      <div className={SUGGESTION_ACTION_ROW_CLASS}>
        <Button
          ref={goRef}
          type="button"
          size="sm"
          className={SUGGESTION_ACTION_BUTTON_CLASS}
          disabled={pending}
          onClick={onGo}
        >
          <ArrowDown className="size-3" />
          Go to next
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className={SUGGESTION_ACTION_BUTTON_CLASS}
          disabled={pending}
          onClick={onDismiss}
        >
          <X className="size-3" />
          Dismiss
        </Button>
      </div>
    </div>
  );
}

/** Incoming card after queue advances. */
function EnteringSuggestionLayer({
  card,
  enterRef,
  showActions,
  pending,
  validation,
  queueStaleHint,
  canResolve,
  supersedesBadge,
  onAccept,
  onDismiss,
}: {
  card: FrozenCard;
  enterRef: RefObject<HTMLDivElement | null>;
  showActions: boolean;
  pending: boolean;
  validation: SuggestionValidation;
  queueStaleHint: string | null;
  canResolve: boolean;
  supersedesBadge?: string;
  onAccept: () => void;
  onDismiss: () => void;
}) {
  const [animateIn, setAnimateIn] = useState(false);

  useLayoutEffect(() => {
    let cancelled = false;
    void afterPaint().then(() => {
      if (!cancelled) setAnimateIn(true);
    });
    return () => {
      cancelled = true;
    };
  }, [card.comment.id]);

  return (
    <div
      ref={enterRef}
      className={cn(animateIn && "suggestion-card-animate-in")}
    >
      <SuggestionCardFace
        card={card}
        phase="steady"
        showActions={showActions}
        pending={pending}
        validation={validation}
        queueStaleHint={queueStaleHint}
        canResolve={canResolve}
        supersedesBadge={supersedesBadge}
        onAccept={onAccept}
        onDismiss={onDismiss}
      />
    </div>
  );
}

export function SectionSuggestionCard({
  section,
  hideWhenEmpty = false,
}: {
  section: SectionType;
  /** In-section slot. Hidden while the review margin already shows this card. */
  hideWhenEmpty?: boolean;
}) {
  const gutterColumnPainted = useReviewGutterColumnPainted();
  const {
    report,
    setReport,
    readOnly,
    currentUserId,
    refresh,
    closeSuggestionComments,
    releaseSuggestionComments,
    markSectionPersisted,
  } = useReportData();
  const { getUser } = useUserDirectory();
  const canResolve =
    !readOnly &&
    (currentUserId === report.authorId ||
      getUser(currentUserId)?.role === "manager");
  const {
    evaluations,
    beginSuggestionApplyTransition,
    enterSuggestionQueueBridge,
    endSuggestionApplyTransition,
    suggestionApplyTransition,
    gutterSuggestionCommentForSection,
    suggestionQueueHeadId,
    suggestionQueueComments,
  } = useReportEvaluations();
  const { setComments, activeCommentId } = useReportComments();
  const { sections, replaceSection } = useReportSections();
  const [pending, setPending] = useState(false);
  const [phase, setPhase] = useState<CardPhase>("steady");
  const [frozenCard, setFrozenCard] = useState<FrozenCard | null>(null);
  const [exitingCard, setExitingCard] = useState<FrozenCard | null>(null);
  const [queueTransition, setQueueTransition] = useState<QueueTransition>(null);
  const exitRef = useRef<HTMLDivElement>(null);
  const enterRef = useRef<HTMLDivElement>(null);

  const sectionOrder = useMemo(
    () =>
      sectionOrderWithOpenSuggestions(
        suggestionCardSectionKeys(report.documentType, {
          metadata: report.metadata as Record<string, unknown> | null,
        }),
        suggestionQueueComments
      ),
    [report.documentType, report.metadata, suggestionQueueComments]
  );

  const queue = useMemo(
    () =>
      preferredOpenSuggestion({
        section,
        comments: suggestionQueueComments,
        evaluations,
        sectionContent: sections[section],
        preferredCommentId: activeCommentId,
        queueHeadCommentId: suggestionQueueHeadId,
      }),
    [
      section,
      suggestionQueueComments,
      evaluations,
      sections,
      activeCommentId,
      suggestionQueueHeadId,
    ]
  );

  const active = queue.active;
  const total = queue.ordered.length;

  const liveCard = useMemo(
    () =>
      active
        ? buildFrozenCard(active, evaluations, queue.index + 1, total)
        : null,
    [active, evaluations, queue.index, total]
  );

  const supersededByActive = useMemo(() => {
    if (!liveCard) return [];
    const content = sections[section];
    if (!content) return [];
    return suggestionsSupersededBy(liveCard.comment, {
      section,
      comments: suggestionQueueComments.filter(
        (c) => c.status === "open" && !c.parentId
      ),
      sectionContent: content as Record<string, unknown>,
    });
  }, [liveCard, section, suggestionQueueComments, sections]);
  const persistedReplacedCount = liveCard
    ? supersededSuggestionIdsFromContent(liveCard.comment.content).length
    : 0;
  const supersedesBadge = formatSupersedesBadge(
    persistedReplacedCount > 0 ? persistedReplacedCount : supersededByActive.length
  );

  const sectionContent = sections[section];

  const activeValidation = useMemo(() => {
    if (!active) {
      return LOCATABLE_VALIDATION;
    }
    return validateSuggestionLocate(active, section, sectionContent);
  }, [active, section, sectionContent]);

  const queueStaleHint = useMemo(() => {
    const { total: openTotal, stale } = countStaleOpenSuggestions(
      section,
      suggestionQueueComments,
      evaluations,
      sectionContent
    );
    if (openTotal <= 1 || stale === 0) return null;
    return `${stale} of ${openTotal} suggestions in this section may no longer apply after recent edits.`;
  }, [section, suggestionQueueComments, evaluations, sectionContent]);

  const bridge = suggestionApplyTransition[section]?.bridge;
  const bridgeNext = useMemo(() => {
    if (!bridge) return null;
    const next = suggestionQueueComments.find(
      (c) => c.id === bridge.nextCommentId && c.status === "open" && !c.parentId
    );
    return next ?? null;
  }, [bridge, suggestionQueueComments]);
  const showBridge = bridgeNext != null;

  // Queue changed under a parked bridge (regen, external resolve) — drop the hold.
  useLayoutEffect(() => {
    if (!bridge) return;
    if (showBridge) return;
    endSuggestionApplyTransition(section);
  }, [bridge, showBridge, section, endSuggestionApplyTransition]);

  const animateEnterNext = useCallback(async () => {
    setQueueTransition("enter");
    setPhase("steady");

    await afterPaint();
    await waitForAnimation(enterRef.current, SUGGESTION_CARD_ENTER_MS);
    await delay(SUGGESTION_INLINE_REVEAL_DELAY_MS);
    setQueueTransition(null);
  }, []);

  const animateQueueTransition = useCallback(
    async (
      closingSnapshot: FrozenCard,
      nextComment: CommentRecord
    ): Promise<QueueAdvanceOutcome> => {
      setFrozenCard(null);
      setExitingCard(closingSnapshot);
      setQueueTransition("exit");
      setPhase("applied");

      await afterPaint();
      await waitForAnimation(exitRef.current, SUGGESTION_CARD_EXIT_MS);

      setExitingCard(null);
      await delay(SUGGESTION_NEXT_PREVIEW_DELAY_MS);

      const needsBridge = !isSuggestionTargetInViewport(nextComment);

      if (needsBridge) {
        enterSuggestionQueueBridge(section, {
          nextCommentId: nextComment.id,
        });
        setQueueTransition(null);
        setPhase("steady");
        return "bridge";
      }

      if (nextComment.section !== section) {
        // The next card already lives on another section's gutter.
        setQueueTransition(null);
        setPhase("steady");
        return "advanced";
      }

      // Nearby next in this section: release the park so the gutter can slide.
      beginSuggestionApplyTransition(section, nextComment.id, "accept");
      setPhase("preparing-next");
      await animateEnterNext();
      return "advanced";
    },
    [
      section,
      enterSuggestionQueueBridge,
      beginSuggestionApplyTransition,
      animateEnterNext,
    ]
  );

  const handleDismissBridge = useCallback(() => {
    if (!showBridge || pending) return;
    endSuggestionApplyTransition(section);
  }, [showBridge, pending, section, endSuggestionApplyTransition]);

  const handleGoToNext = useCallback(async () => {
    if (!showBridge || !bridgeNext || pending) return;

    scrollToSuggestionComment(bridgeNext);

    if (bridgeNext.section !== section) {
      endSuggestionApplyTransition(section);
      return;
    }

    const mode = suggestionApplyTransition[section]?.mode ?? "accept";
    // Clear park Y so the gutter can follow the next field; keep preview held
    // until the enter animation finishes.
    beginSuggestionApplyTransition(section, bridgeNext.id, mode);

    setPending(true);
    try {
      await afterPaint();
      await animateEnterNext();
    } finally {
      endSuggestionApplyTransition(section);
      setPending(false);
    }
  }, [
    showBridge,
    bridgeNext,
    pending,
    section,
    suggestionApplyTransition,
    beginSuggestionApplyTransition,
    animateEnterNext,
    endSuggestionApplyTransition,
  ]);

  const handleAccept = useCallback(async () => {
    if (!liveCard || pending || !canResolve) return;

    const locateCheck = validateSuggestionLocate(
      liveCard.comment,
      section,
      sections[section]
    );
    if (!locateCheck.canApply) {
      toast.error(suggestionStaleMessage(locateCheck));
      return;
    }

    const snapshot = liveCard;
    const commentId = snapshot.comment.id;
    const nextTarget = nextOpenSuggestionAfterResolve(
      commentId,
      section,
      suggestionQueueComments,
      evaluations,
      sectionOrder
    );
    // Capture before comments/gutter re-anchor after resolve.
    const parkCenterY = nextTarget
      ? measureSuggestionGutterParkCenterY(section)
      : null;

    setPending(true);
    setFrozenCard(snapshot);
    setPhase("applying");

    let retainHold = false;
    closeSuggestionComments([commentId]);
    try {
      beginSuggestionApplyTransition(section, commentId, "accept", {
        parkCenterY: parkCenterY ?? undefined,
      });

      const result = await acceptSuggestion({
        reportId: report.id,
        section,
        comment: snapshot.comment,
        sectionContent: (sections[section] as Record<string, unknown>) ?? {},
        applyMode: suggestionApplyModeFor(getDocumentType(report.documentType)),
        openComments: suggestionQueueComments.filter(
          (c) => c.status === "open" && !c.parentId
        ),
        documentType: report.documentType,
        reportSections: sections,
        identityCurrent: identityCurrentFromReport(report),
      });
      if (!result.ok) {
        if (result.reason === "status_failed") {
          throw (
            result.error instanceof CommentPersistError
              ? result.error
              : new CommentPersistError(0, "Could not update suggestion")
          );
        }
        if (result.reason === "save_failed") {
          throw (
            result.error instanceof SectionPersistError
              ? result.error
              : new SectionPersistError(0, "Failed to save section")
          );
        }
        if (result.reason === "placeholder_conflict") {
          throw new Error(PLACEHOLDER_CONFLICT_MESSAGE);
        }
        if (result.reason === "duplicate_document_no") {
          throw (
            result.error instanceof IdentityDuplicateError
              ? result.error
              : new IdentityDuplicateError()
          );
        }
        throw new Error("Suggestion could not be located");
      }
      if (result.nextIdentity) {
        setReport((prev) => applyIdentityPatchToReport(prev, result.nextIdentity!));
      } else if (!isIdentitySuggestion(snapshot.comment)) {
        replaceSection(section, result.nextSection as unknown);
        applyRelatedSectionUpdates(replaceSection, result.nextRelatedSections);
      }
      closeSuggestionComments(result.dismissed.map((row) => row.id));
      if (!result.nextIdentity) {
        markSectionPersisted(section, result.nextSection);
        for (const [related, content] of Object.entries(
          result.nextRelatedSections ?? {}
        )) {
          if (content) markSectionPersisted(related, content);
        }
      }

      setComments((prev) =>
        prev
          .map((c) => {
            const dismissed = result.dismissed.find((row) => row.id === c.id);
            if (dismissed) return dismissed;
            if (c.id === commentId) return { ...c, status: "resolved" as const };
            return c;
          })
          .filter((c) => c.status !== "dismissed")
      );
      setPhase("applied");
      await delay(SUGGESTION_APPLY_SETTLE_MS);

      if (nextTarget) {
        const outcome = await animateQueueTransition(snapshot, nextTarget);
        retainHold = outcome === "bridge";
      } else {
        setFrozenCard(null);
        setPhase("steady");
        await delay(SUGGESTION_INLINE_REVEAL_DELAY_MS);
      }

      toast.success("Suggestion applied");
    } catch (err) {
      console.error(err);
      releaseSuggestionComments([commentId]);
      toast.error(
        err instanceof IdentityDuplicateError
          ? err.message
          : err instanceof SectionPersistError
            ? err.message
            : err instanceof CommentPersistError
              ? "Change saved but couldn't mark suggestion as resolved. It may reappear — try dismissing it."
              : err instanceof Error && err.message === PLACEHOLDER_CONFLICT_MESSAGE
                ? err.message
                : "Could not apply suggestion"
      );
      await refresh();
      setFrozenCard(null);
      setExitingCard(null);
      setQueueTransition(null);
      setPhase("steady");
    } finally {
      if (!retainHold) {
        endSuggestionApplyTransition(section);
      }
      setPending(false);
    }
  }, [
    liveCard,
    pending,
    canResolve,
    section,
    sections,
    suggestionQueueComments,
    evaluations,
    sectionOrder,
    report,
    setReport,
    replaceSection,
    animateQueueTransition,
    setComments,
    refresh,
    closeSuggestionComments,
    releaseSuggestionComments,
    markSectionPersisted,
    beginSuggestionApplyTransition,
    endSuggestionApplyTransition,
  ]);

  const handleDismiss = useCallback(async () => {
    if (!liveCard || pending || !canResolve) return;

    const snapshot = liveCard;
    const commentId = snapshot.comment.id;
    const nextTarget = nextOpenSuggestionAfterResolve(
      commentId,
      section,
      suggestionQueueComments,
      evaluations,
      sectionOrder
    );
    const parkCenterY = nextTarget
      ? measureSuggestionGutterParkCenterY(section)
      : null;

    setPending(true);
    setFrozenCard(snapshot);
    setPhase("applying");

    let retainHold = false;
    closeSuggestionComments([commentId]);
    try {
      beginSuggestionApplyTransition(section, commentId, "dismiss", {
        parkCenterY: parkCenterY ?? undefined,
      });

      const result = await dismissSuggestion({
        reportId: report.id,
        section,
        comment: snapshot.comment,
        sectionContent: (sections[section] as Record<string, unknown>) ?? {},
      });
      if (!result.ok) {
        if (result.reason === "status_failed") {
          throw (
            result.error instanceof CommentPersistError
              ? result.error
              : new CommentPersistError(0, "Could not update suggestion")
          );
        }
        if (result.reason === "save_failed") {
          throw (
            result.error instanceof SectionPersistError
              ? result.error
              : new SectionPersistError(0, "Failed to save section")
          );
        }
        throw new Error("Failed to save section");
      }
      if (result.nextSection) {
        replaceSection(
          section,
          result.nextSection as unknown
        );
        markSectionPersisted(section, result.nextSection);
      }
      setComments((prev) => prev.filter((c) => c.id !== commentId));

      setPhase("applied");
      await delay(SUGGESTION_APPLY_SETTLE_MS);

      if (nextTarget) {
        const outcome = await animateQueueTransition(snapshot, nextTarget);
        retainHold = outcome === "bridge";
      } else {
        setFrozenCard(null);
        setPhase("steady");
        await delay(SUGGESTION_INLINE_REVEAL_DELAY_MS);
      }

      toast.success("Suggestion dismissed");
    } catch (err) {
      console.error(err);
      releaseSuggestionComments([commentId]);
      toast.error(
        err instanceof CommentPersistError || err instanceof SectionPersistError
          ? err.message
          : "Could not dismiss suggestion"
      );
      await refresh();
      setFrozenCard(null);
      setExitingCard(null);
      setQueueTransition(null);
      setPhase("steady");
    } finally {
      if (!retainHold) {
        endSuggestionApplyTransition(section);
      }
      setPending(false);
    }
  }, [
    liveCard,
    pending,
    canResolve,
    section,
    sections,
    suggestionQueueComments,
    evaluations,
    sectionOrder,
    report.id,
    replaceSection,
    animateQueueTransition,
    setComments,
    refresh,
    closeSuggestionComments,
    releaseSuggestionComments,
    markSectionPersisted,
    beginSuggestionApplyTransition,
    endSuggestionApplyTransition,
  ]);

  const hideBecauseGutterShowsThisCard =
    hideWhenEmpty &&
    !showDocumentSuggestionCard({
      documentSlot: true,
      gutterColumnPainted,
      sectionHasGutterCard: Boolean(gutterSuggestionCommentForSection(section)),
    });
  if (hideBecauseGutterShowsThisCard) return null;

  if (showBridge && bridgeNext) {
    const nextSection =
      typeof bridgeNext.section === "string" ? bridgeNext.section : null;
    const nextSectionLabel =
      nextSection && nextSection !== section
        ? (resolveSection(report.documentType, nextSection)?.label ?? null)
        : null;
    const remainingTotal = countOpenAiSuggestions(suggestionQueueComments);
    const nextEval = bridgeNext.evaluationId
      ? evaluations.find((e) => e.id === bridgeNext.evaluationId)
      : undefined;
    return (
      <SuggestionQueueBridgeCard
        remainingTotal={remainingTotal}
        nextSectionLabel={nextSectionLabel}
        criterionLabel={nextEval?.criterionLabel}
        pending={pending}
        onGo={() => {
          void handleGoToNext();
        }}
        onDismiss={handleDismissBridge}
      />
    );
  }

  if (!liveCard && !exitingCard && !frozenCard) {
    if (hideWhenEmpty) return null;
    return (
      <p className="text-[11px] text-[var(--muted-foreground)] px-1 py-2">
        No pending suggestions for this section. Run criteria, then use Suggest fixes
        when gaps appear.
      </p>
    );
  }

  if (queueTransition === "exit" && exitingCard) {
    return (
      <div className="suggestion-card-stack">
        <ExitingSuggestionLayer card={exitingCard} phase={phase} exitRef={exitRef} />
      </div>
    );
  }

  if (queueTransition === "enter" && liveCard) {
    return (
      <EnteringSuggestionLayer
        card={liveCard}
        enterRef={enterRef}
        showActions
        pending={pending}
        validation={activeValidation}
        queueStaleHint={queueStaleHint}
        canResolve={canResolve}
        supersedesBadge={supersedesBadge}
        onAccept={handleAccept}
        onDismiss={handleDismiss}
      />
    );
  }

  const displayCard = frozenCard ?? liveCard;
  if (!displayCard) return null;

  return (
    <SuggestionCardFace
      card={displayCard}
      phase={phase}
      showActions={phase === "steady"}
      pending={pending}
      validation={
        displayCard.comment.id === active?.id
          ? activeValidation
          : LOCATABLE_VALIDATION
      }
      queueStaleHint={phase === "steady" ? queueStaleHint : null}
      canResolve={canResolve}
      supersedesBadge={phase === "steady" ? supersedesBadge : undefined}
      onAccept={handleAccept}
      onDismiss={handleDismiss}
    />
  );
}
