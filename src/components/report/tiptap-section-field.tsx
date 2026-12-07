"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { posToDOMRect, type Content, type JSONContent, type Editor } from "@tiptap/core";
import { useEditor, useEditorState, EditorContent } from "@tiptap/react";
import { BubbleMenu, FloatingMenu } from "@tiptap/react/menus";
import StarterKit from "@tiptap/starter-kit";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import { Color } from "@tiptap/extension-color";
import { TextStyle } from "@tiptap/extension-text-style";
import Placeholder from "@tiptap/extension-placeholder";
import { BulletListWithStyle } from "@/lib/tiptap/bullet-list-with-style";
import { ImageInline } from "@/lib/tiptap/image-inline";
import { MathBlock, MathInline } from "@/lib/tiptap/math-nodes";
import { TableRef } from "@/lib/tiptap/table-ref";
import { TableRow } from "@tiptap/extension-table-row";
import { TableCellWithVerticalAlign, TableHeaderWithVerticalAlign } from "@/lib/tiptap/table-cell-vertical-align";
import { TableWithColumnWidths } from "@/lib/tiptap/table-column-widths";
import { toast } from "sonner";
import {
  Loader2,
  MessageSquarePlus,
  Plus,
  Minus,
  Trash2,
  ToggleLeft,
  Columns3,
  Rows3,
  AlignLeft,
  AlignCenter,
  AlignRight,
  ArrowUpToLine,
  AlignVerticalJustifyCenter,
  ArrowDownToLine,
  Combine,
  Split,
} from "lucide-react";
import { isBulkSuggestionApply } from "@/lib/suggestions/apply-transition";
import {
  useReportComments,
  useReportData,
  useReportEditors,
  useReportEvaluations,
  useReportPlaceholders,
  useReportSections,
} from "@/providers/report-provider";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useUserDirectory } from "@/providers/user-directory-provider";
import { cn } from "@/lib/utils";
import { createCommentHighlightExtension } from "@/lib/tiptap/comment-highlights";
import type { CommentHighlightRange, CommentHighlightHandlers } from "@/lib/tiptap/comment-highlights";
import {
  createReviewLocateHighlightExtension,
  REVIEW_LOCATE_BLOCK_CLASS,
  REVIEW_LOCATE_CLASS,
  REVIEW_LOCATE_REFRESH_META,
  type ReviewLocatePaint,
} from "@/lib/tiptap/review-locate-highlight";
import { reviewLocateMatchesField } from "@/lib/review/locate";
import {
  citationRefreshMeta,
  createCitationHighlightExtension,
  type CitationOpenHandlers,
} from "@/lib/tiptap/citation-highlights";
import { openCitedDocumentOrToast } from "@/lib/citations/open-cited-document";
import { useReportAttachments } from "@/providers/report-attachments-provider";
import { TableRefFieldContext } from "@/providers/table-ref-numbers";
import {
  createPlaceholderHighlightExtension,
  isSelectionOverPlaceholder,
  placeholderRefreshMeta,
} from "@/lib/tiptap/placeholder-highlights";
import {
  rectIntersectsBounds,
  shouldShowSelectionCommentBubble,
} from "@/lib/tiptap/selection-comment-anchor";
import {
  SuggestionInsert,
  SuggestionDelete,
  TrackChangesExtension,
  TrackChangesKeyboardExtension,
} from "@/lib/tiptap/suggestion-marks";
import { SuggestionPreviewLock } from "@/lib/tiptap/suggestion-preview-lock";
import {
  createSuggestionActionWidgetsExtension,
  suggestionActionWidgetsRefreshMeta,
  type SuggestionActionWidgetState,
} from "@/lib/tiptap/suggestion-action-widgets";
import {
  collectPendingSuggestionMarkIds,
  injectSuggestionMarks,
  resolveSuggestionPreviewSyncDoc,
  richDocsMatchIgnoringAiPreview,
  richFieldHasLocalTextEdits,
  shouldApplyExternalValueToEditor,
  shouldSkipSuggestionDocSync,
  stripPendingSuggestionsExcept,
} from "@/lib/tiptap/suggestion-inject";
import { AI_AUTHOR_ID } from "@/lib/ai/constants";
import {
  isAiSuggestionKind,
  parseAiFixCommentContent,
  parseAiRedraftCommentContent,
} from "@/lib/ai/suggestion-gating";
import { buildInactiveSuggestionCss } from "@/lib/tiptap/inactive-suggestion-css";
import { buildTrackedDiffDoc } from "@/lib/suggestions/tracked-diff";
import { injectMergePreview, resolveSuggestionMerge } from "@/lib/suggestions/resolve-merge";
import { readSuggestionRecord } from "@/lib/suggestions/suggestion-record";
import { markdownToDoc } from "@/lib/tiptap/markdown-to-doc";
import { normalizeRichField } from "@/lib/tiptap/rich-text";
import {
  editorHeadingLevels,
  getDocumentType,
  suggestionApplyModeFor,
} from "@/lib/document-types";
import { afterPaint } from "@/lib/suggestions/apply-transition";
import { setRichEditorContentPreservingViewport } from "@/lib/suggestions/preserve-suggestion-viewport";
import {
  buildSuggestionEdit,
  narrativeHasSuggestionMarks,
  removePendingNarrativeSuggestion,
} from "@/lib/suggestions/apply-narrative-suggestion";
import {
  acceptSuggestion,
  applyRelatedSectionUpdates,
  dismissSuggestion,
  CommentPersistError,
  PLACEHOLDER_CONFLICT_MESSAGE,
  SUGGESTION_CONFLICT_MESSAGE,
  SectionPersistError,
} from "@/lib/suggestions/accept-suggestion";
import { getRichFieldValue } from "@/lib/suggestions/rich-field-value";
import { suggestionTargetsField } from "@/lib/suggestions/resolve-suggestion-field-path";
import { validateSuggestionLocate } from "@/lib/suggestions/validate-suggestion";
import { buildTableOperationPreviewDoc } from "@/lib/suggestions/table-preview";
import { applyDrawingOperationToDoc } from "@/lib/drawings/apply-drawing";
import { documentContentsFromReportState } from "@/lib/suggestions/document-table-number";
import { isRichTargetField } from "@/lib/ai/suggest-target-fields";
import { editorRegistryKey } from "@/providers/report-provider";
import { isTrackChangesFieldEditable } from "@/lib/reports/section-save-policy";
import type { SectionType } from "@/db/schema";
import { TiptapEditorContextMenu } from "@/components/report/tiptap-editor-context-menu";

const GENERIC_RICH_FIELD_OPTIONS = { preserveHeadings: true } as const;
const GENERIC_MARKDOWN_OPTIONS = { headingNodes: true } as const;

function tableToolbarUi(editor: Editor) {
  const inTable = editor.isActive("table");
  const attrs = inTable
    ? editor.isActive("tableHeader")
      ? editor.getAttributes("tableHeader")
      : editor.getAttributes("tableCell")
    : null;
  return {
    canMerge: editor.can().mergeCells(),
    canSplit: editor.can().splitCell(),
    tableHAlign: (attrs?.align as string | undefined) ?? null,
    tableVAlign: (attrs?.verticalAlign as string | undefined) ?? null,
  };
}

export function TableEditToolbar({ editor }: { editor: Editor }) {
  // TipTap v3 does not re-render the parent on selection. Subscribe here so
  // Merge / Split enable as soon as a CellSelection covers more than one cell.
  const {
    canMerge,
    canSplit,
    tableHAlign,
    tableVAlign,
  } = useEditorState({
    editor,
    selector: ({ editor: ed }) => tableToolbarUi(ed),
  });

  return (
    <div
      data-testid="table-edit-toolbar"
      className="z-50 flex max-w-[min(100vw-1.5rem,36rem)] flex-wrap items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--card)] px-1.5 py-1 shadow-md"
      onMouseDown={(e) => e.preventDefault()}
    >
      <span className="w-full px-0.5 text-[10px] font-medium uppercase tracking-wide text-[var(--muted-foreground)] sm:w-auto sm:pr-1">
        Table
      </span>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-6 px-1.5 text-xs gap-1"
        onClick={() => editor.chain().focus().addColumnBefore().run()}
        title="Add column before"
      >
        <Columns3 className="size-3" />
        <Plus className="size-2.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-6 px-1.5 text-xs gap-1"
        onClick={() => editor.chain().focus().addColumnAfter().run()}
        title="Add column after"
      >
        <Plus className="size-2.5" />
        <Columns3 className="size-3" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-6 px-1.5 text-xs gap-1"
        onClick={() => editor.chain().focus().addRowBefore().run()}
        title="Add row before"
      >
        <Rows3 className="size-3" />
        <Plus className="size-2.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-6 px-1.5 text-xs gap-1"
        onClick={() => editor.chain().focus().addRowAfter().run()}
        title="Add row after"
      >
        <Plus className="size-2.5" />
        <Rows3 className="size-3" />
      </Button>
      <div className="w-px h-4 bg-[var(--border)] mx-0.5" />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-6 px-1.5 text-xs gap-1"
        onClick={() => editor.chain().focus().deleteColumn().run()}
        title="Delete column"
      >
        <Columns3 className="size-3" />
        <Minus className="size-2.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-6 px-1.5 text-xs gap-1"
        onClick={() => editor.chain().focus().deleteRow().run()}
        title="Delete row"
      >
        <Rows3 className="size-3" />
        <Minus className="size-2.5" />
      </Button>
      <div className="w-px h-4 bg-[var(--border)] mx-0.5" />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-6 px-1.5 text-xs gap-1"
        data-testid="table-merge-cells"
        disabled={!canMerge}
        onClick={() => editor.chain().focus().mergeCells().run()}
        title="Merge selected cells"
      >
        <Combine className="size-3" />
        Merge
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-6 px-1.5 text-xs gap-1"
        data-testid="table-split-cell"
        disabled={!canSplit}
        onClick={() => editor.chain().focus().splitCell().run()}
        title="Split merged cell"
      >
        <Split className="size-3" />
        Split
      </Button>
      <div className="w-px h-4 bg-[var(--border)] mx-0.5" />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-6 px-1.5 text-xs gap-1"
        onClick={() => editor.chain().focus().toggleHeaderRow().run()}
        title="Toggle header row"
      >
        <ToggleLeft className="size-3" />
        Header
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-6 px-1.5 text-xs gap-1 text-[var(--destructive)]"
        onClick={() => editor.chain().focus().deleteTable().run()}
        title="Delete table"
      >
        <Trash2 className="size-3" />
        Delete
      </Button>
      <div className="w-px h-4 bg-[var(--border)] mx-0.5" />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className={cn(
          "h-6 px-1.5",
          tableHAlign === "left" && "bg-brand-100 text-foreground"
        )}
        onClick={() => editor.chain().focus().setCellAttribute("align", "left").run()}
        title="Align cell left"
      >
        <AlignLeft className="size-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className={cn("h-6 px-1.5", tableHAlign === "center" && "bg-brand-100 text-foreground")}
        onClick={() => editor.chain().focus().setCellAttribute("align", "center").run()}
        title="Align cell center"
      >
        <AlignCenter className="size-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className={cn("h-6 px-1.5", tableHAlign === "right" && "bg-brand-100 text-foreground")}
        onClick={() => editor.chain().focus().setCellAttribute("align", "right").run()}
        title="Align cell right"
      >
        <AlignRight className="size-3.5" />
      </Button>
      <div className="w-px h-4 bg-[var(--border)] mx-0.5" />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className={cn("h-6 px-1.5", tableVAlign === "top" && "bg-brand-100 text-foreground")}
        onClick={() => editor.chain().focus().setCellAttribute("verticalAlign", "top").run()}
        title="Align cell top"
      >
        <ArrowUpToLine className="size-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className={cn("h-6 px-1.5", tableVAlign === "middle" && "bg-brand-100 text-foreground")}
        onClick={() => editor.chain().focus().setCellAttribute("verticalAlign", "middle").run()}
        title="Align cell middle"
      >
        <AlignVerticalJustifyCenter className="size-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className={cn("h-6 px-1.5", tableVAlign === "bottom" && "bg-brand-100 text-foreground")}
        onClick={() => editor.chain().focus().setCellAttribute("verticalAlign", "bottom").run()}
        title="Align cell bottom"
      >
        <ArrowDownToLine className="size-3.5" />
      </Button>
    </div>
  );
}

export type TiptapSectionFieldProps = {
  section: SectionType;
  contentPath: string;
  /** Omit to hide the uppercase field label (paged documents). */
  label?: string;
  placeholder?: string;
  className?: string;
  value: JSONContent;
  onChange: (doc: JSONContent) => void;
  /** Persist immediately after accept/reject suggestion (autosave flush). */
  onFlushSave?: () => void | Promise<void>;
  /** When true, the field stays read-only even with track changes on. */
  locked?: boolean;
  /** Shrink the editor chrome for read-only blocks (e.g. signature tables). */
  compact?: boolean;
  /** `page` is a Letter-sized surface without the boxed input chrome. */
  chrome?: "input" | "page";
  /**
   * Override the document-type heading toolbar. `false` matches investigation
   * report fields (no H1–H4 in the box).
   */
  headings?: false;
};

export function TiptapSectionField({
  section,
  contentPath,
  label,
  placeholder = "Write here…",
  className,
  value,
  onChange,
  locked = false,
  compact = false,
  chrome = "input",
  headings,
}: TiptapSectionFieldProps) {
  const {
    report,
    readOnly,
    trackChangesMode,
    workspaceMode,
    currentUserId,
    getSectionId,
    refresh,
    closeSuggestionComments,
    releaseSuggestionComments,
    markSectionPersisted,
  } = useReportData();
  const {
    comments,
    setComments,
    activeCommentId,
    setActiveCommentId,
    setActiveAnchorId,
    hoveredCommentIds,
    setHoveredCommentIds,
    clearHoveredCommentIds,
    pendingCommentFocusCommentId,
    acknowledgeCommentFocus,
  } = useReportComments();
  const { focusedPanelPlaceholderId } = useReportPlaceholders();
  const focusedPanelPlaceholderIdRef = useRef(focusedPanelPlaceholderId);
  useEffect(() => {
    focusedPanelPlaceholderIdRef.current = focusedPanelPlaceholderId;
  }, [focusedPanelPlaceholderId]);
  const { registerEditor, registerLiveEditorSync, setActiveEditor, activeEditorKey } =
    useReportEditors();
  const isRichField = isRichTargetField(section, contentPath);
  const thisEditorKey = editorRegistryKey(section, contentPath);
  const {
    activeSuggestionIdForSection,
    isSuggestionPreviewHeld,
    suggestionApplyTransition,
    beginSuggestionApplyTransition,
    endSuggestionApplyTransition,
    reviewLocate,
  } = useReportEvaluations();
  const { replaceSection, sections } = useReportSections();
  const sectionsRef = useRef(sections);
  useLayoutEffect(() => {
    sectionsRef.current = sections;
  }, [sections]);
  const { getUser } = useUserDirectory();
  const activeSuggestionId = activeSuggestionIdForSection(section);
  const suggestionWidgetStateRef = useRef<SuggestionActionWidgetState>({
    enabled: true,
    actionableEvaluationIds: new Set<string>(),
    pendingId: null as string | null,
    onAccept: () => {},
    onIgnore: () => {},
  });
  const tablePreviewSuggestionIdRef = useRef<string | null>(null);

  const rangesRef = useRef<CommentHighlightRange[]>([]);
  const reviewLocatePaintRef = useRef<ReviewLocatePaint | null>(null);
  const paintedLocateKeyRef = useRef<string | null>(null);
  reviewLocatePaintRef.current =
    reviewLocate && reviewLocateMatchesField(reviewLocate, section, contentPath)
      ? {
          anchor: reviewLocate.anchor,
          needle: reviewLocate.needle,
          occurrence: reviewLocate.occurrence,
        }
      : null;
  const handlersRef = useRef<CommentHighlightHandlers>({
    onCommentActivate: () => {},
    onCommentHover: () => {},
    onCommentDeactivate: () => {},
    onAiSuggestionMarkActivate: () => {},
  });

  const { attachments, openDocument } = useReportAttachments();
  const citationHandlersRef = useRef<CitationOpenHandlers>({
    onOpenCitation: () => {},
  });
  const knownCitationFilenamesRef = useRef<string[]>([]);
  const knownAttachmentIdsRef = useRef<string[]>([]);
  useLayoutEffect(() => {
    citationHandlersRef.current = {
      onOpenCitation: (raw) =>
        openCitedDocumentOrToast({ raw, attachments, openDocument }),
    };
    knownCitationFilenamesRef.current = attachments.map(
      (attachment) => attachment.filename
    );
    // An analysis id is the same 24-char shape as an attachment id; without
    // the real list one rendered as a live citation link.
    knownAttachmentIdsRef.current = attachments.map(
      (attachment) => attachment.id
    );
  }, [attachments, openDocument]);

  const getRanges = useCallback(() => rangesRef.current, []);
  const getHandlers = useCallback(() => handlersRef.current, []);
  const getCitationHandlers = useCallback(
    () => citationHandlersRef.current,
    []
  );
  const getKnownCitationFilenames = useCallback(
    () => knownCitationFilenamesRef.current,
    []
  );
  const getKnownAttachmentIds = useCallback(
    () => knownAttachmentIdsRef.current,
    []
  );

  const highlightExtension = useMemo(
    () =>
      // eslint-disable-next-line react-hooks/refs -- ProseMirror calls getters at transaction time, not during render
      createCommentHighlightExtension(getRanges, getHandlers),
    [getRanges, getHandlers]
  );

  const suggestionWidgetsExtension = useMemo(
    () =>
      // eslint-disable-next-line react-hooks/refs -- ProseMirror reads this getter from plugin callbacks, not during React render
      createSuggestionActionWidgetsExtension(() => suggestionWidgetStateRef.current),
    []
  );

  // Keep this extension identity stable. `useEditor` rebuilds the whole
  // ProseMirror view when an extension object changes; doing that on panel
  // fill-input focus leaves a ghost caret (input looks focused, keys go
  // nowhere). Decorations refresh via `placeholderRefreshMeta` below.
  const placeholderHighlightExtension = useMemo(
    () =>
      createPlaceholderHighlightExtension(
        // eslint-disable-next-line react-hooks/refs -- ProseMirror calls this getter on refresh, not during render
        () => focusedPanelPlaceholderIdRef.current,
        { section, contentPath }
      ),
    [section, contentPath]
  );

  const citationHighlightExtension = useMemo(() => {
    /* eslint-disable react-hooks/refs -- ProseMirror calls these getters on click, not during render */
    return createCitationHighlightExtension(
      getCitationHandlers,
      getKnownCitationFilenames,
      getKnownAttachmentIds
    );
    /* eslint-enable react-hooks/refs */
  }, [getCitationHandlers, getKnownCitationFilenames, getKnownAttachmentIds]);

  const reviewLocateExtension = useMemo(
    () =>
      // eslint-disable-next-line react-hooks/refs -- ProseMirror reads this getter on refresh, not during render
      createReviewLocateHighlightExtension(() => reviewLocatePaintRef.current),
    []
  );

  const filteredRanges = useMemo(() => {
    return comments
      .filter(
        (c) =>
          !c.parentId &&
          !isAiSuggestionKind(c.kind) &&
          c.section === section &&
          c.contentPath === contentPath &&
          c.fromPos != null &&
          c.toPos != null
      )
      .map((c) => ({
        id: c.id,
        from: c.fromPos!,
        to: c.toPos!,
        resolved: c.status === "resolved",
        active: activeCommentId === c.id,
        hovered: hoveredCommentIds.includes(c.id),
        ai: c.kind?.startsWith("ai_") ?? false,
      }));
  }, [comments, section, contentPath, activeCommentId, hoveredCommentIds]);

  useLayoutEffect(() => {
    rangesRef.current = filteredRanges;
  }, [filteredRanges]);

  // Track-changes toggle controls *capture of new edits* only. Existing
  // suggestion marks (from prior typing while TC was on, or from AI fixes
  // injected server-side) stay visible regardless of the toggle, until the
  // author explicitly accepts or ignores them. Stripping them on toggle-off
  // would silently destroy reviewer intent.
  const onChangeRef = useRef(onChange);
  useLayoutEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);
  /**
   * Extension onCreate runs before the field's onCreate and the normalize
   * transaction is the first update after paint — not a microtask. Stay
   * silent until two frames after the editor instance exists.
   */
  const skipHydrateUpdateRef = useRef(true);

  const editable = isTrackChangesFieldEditable({
    locked,
    readOnly,
    trackChangesMode,
  });
  const editableRef = useRef(editable);
  useLayoutEffect(() => {
    editableRef.current = editable;
  }, [editable]);
  const manager = getUser(currentUserId)?.role === "manager";
  const canInlineComment =
    (report.status === "submitted" || report.status === "in_review" || report.status === "draft") &&
    (manager ? workspaceMode === "review" : currentUserId === report.authorId);

  const [commentComposing, setCommentComposing] = useState(false);
  const [commentDraft, setCommentDraft] = useState("");
  const [pendingSel, setPendingSel] = useState<{ from: number; to: number } | null>(null);
  const [posting, setPosting] = useState(false);
  const headingLevels =
    headings === false
      ? false
      : editorHeadingLevels(getDocumentType(report.documentType));
  const headingEnabled = headingLevels !== false;
  const suggestionPersistMode = suggestionApplyModeFor(
    getDocumentType(report.documentType)
  );
  const richFieldOptions = headingEnabled
    ? GENERIC_RICH_FIELD_OPTIONS
    : undefined;
  const markdownOptions = headingEnabled
    ? GENERIC_MARKDOWN_OPTIONS
    : undefined;

  const editor = useEditor(
    {
      immediatelyRender: false,
      autofocus: false,
      extensions: [
        StarterKit.configure({
          heading:
            headingLevels === false ? false : { levels: [...headingLevels] },
          bulletList: false,
        }),
        BulletListWithStyle,
        Subscript,
        Superscript,
        TextStyle,
        Color,
        ImageInline,
        MathInline,
        MathBlock,
        TableRef,
        Placeholder.configure({ placeholder }),
        TableWithColumnWidths.configure({ resizable: false }),
        TableRow,
        TableCellWithVerticalAlign,
        TableHeaderWithVerticalAlign,
        SuggestionInsert,
        SuggestionDelete,
        SuggestionPreviewLock,
        TrackChangesKeyboardExtension,
        TrackChangesExtension,
        highlightExtension,
        suggestionWidgetsExtension,
        placeholderHighlightExtension,
        citationHighlightExtension,
        reviewLocateExtension,
      ],
      content: normalizeRichField(value, richFieldOptions),
      editable,
      onUpdate: ({ editor: ed }) => {
        if (skipHydrateUpdateRef.current) return;
        // Structural table previews are editor-local. Persisting them makes
        // a later insert_rows card validate against painted cells and look
        // like it never landed (stale / canPreview false).
        if (tablePreviewSuggestionIdRef.current) return;
        // View-only replicas must not write into the live section JSON.
        if (!editableRef.current) return;
        const json = ed.getJSON() as JSONContent;
        // Do not use flushSync here: onUpdate can run during useEffect (e.g. setContent sync), and React 19 forbids flushSync inside lifecycle methods.
        onChangeRef.current(json);
      },
    },
    [highlightExtension, placeholder, placeholderHighlightExtension, citationHighlightExtension, suggestionWidgetsExtension, reviewLocateExtension]
  );

  useEffect(() => {
    if (!editor) return;
    skipHydrateUpdateRef.current = true;
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        skipHydrateUpdateRef.current = false;
      });
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [editor]);

  useLayoutEffect(() => {
    handlersRef.current = {
      onCommentActivate: (id: string) => {
        setActiveCommentId(id);
        setActiveAnchorId(id);
        const c = comments.find((x) => x.id === id && !x.parentId);
        if (!c || c.fromPos == null || c.toPos == null) return;
        if (c.kind?.startsWith("ai_")) return;
        if (!editor) return;
        editor.chain().focus().setTextSelection({ from: c.fromPos, to: c.toPos }).run();
      },
      onAiSuggestionMarkActivate: (suggestionId: string) => {
        const c = comments.find((x) => !x.parentId && x.id === suggestionId);
        if (!c) return;
        setActiveCommentId(c.id);
        setActiveAnchorId(c.id);
      },
      onCommentHover: (ids: string[]) => {
        if (ids.length === 0) {
          clearHoveredCommentIds();
        } else {
          setHoveredCommentIds(ids);
        }
      },
      onCommentDeactivate: () => {
        setActiveCommentId(null);
        setActiveAnchorId(null);
      },
    };
  }, [
    editor,
    comments,
    setActiveCommentId,
    setActiveAnchorId,
    setHoveredCommentIds,
    clearHoveredCommentIds,
  ]);

  useEffect(() => {
    if (!editor || !pendingCommentFocusCommentId) return;
    const root = comments.find(
      (c) => c.id === pendingCommentFocusCommentId && !c.parentId
    );
    if (!root || root.section !== section || root.contentPath !== contentPath) return;
    if (root.fromPos == null || root.toPos == null) {
      acknowledgeCommentFocus();
      return;
    }
    editor.chain().focus().setTextSelection({ from: root.fromPos, to: root.toPos }).run();
    acknowledgeCommentFocus();

    // Trigger pulse animation on the freshly-focused highlight.
    requestAnimationFrame(() => {
      const el = editor.view.dom.querySelector(
        `.comment-highlight-active[data-comment-id="${root.id}"]`
      );
      if (el) {
        el.classList.remove("comment-highlight-pulse");
        void (el as HTMLElement).offsetWidth;
        el.classList.add("comment-highlight-pulse");
      }
    });
  }, [
    editor,
    pendingCommentFocusCommentId,
    comments,
    section,
    contentPath,
    acknowledgeCommentFocus,
  ]);

  useEffect(() => {
    if (!editor) return;
    const s = editor.storage.trackChanges as { enabled: boolean; authorId: string } | undefined;
    if (s) {
      // TipTap extension storage is intentionally mutable configuration.
      // eslint-disable-next-line react-hooks/immutability -- TipTap mutates extension storage for runtime toggles
      s.enabled = trackChangesMode === true;
      s.authorId = currentUserId;
    }
  }, [editor, trackChangesMode, currentUserId]);

  useEffect(() => {
    if (!editor) return;
    const unregister = registerEditor(section, contentPath, editor);
    return unregister;
  }, [editor, registerEditor, section, contentPath]);

  const liveDirtyRef = useRef(false);

  useEffect(() => {
    if (!editor) return;
    const markDirty = () => {
      liveDirtyRef.current = true;
    };
    editor.on("update", markDirty);
    return () => {
      editor.off("update", markDirty);
    };
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    return registerLiveEditorSync(
      section,
      contentPath,
      () => {
        if (editor.isDestroyed) return;
        liveDirtyRef.current = false;
        onChangeRef.current(editor.getJSON() as JSONContent);
      },
      () => liveDirtyRef.current
    );
  }, [editor, registerLiveEditorSync, section, contentPath]);

  useEffect(() => {
    if (!editor || !editable) return;
    const onFocus = () => setActiveEditor(section, contentPath);
    editor.on("focus", onFocus);
    return () => {
      editor.off("focus", onFocus);
    };
  }, [editor, editable, section, contentPath, setActiveEditor]);

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(editable);
  }, [editor, editable]);

  const applySuggestionInEditorRef = useRef<
    (suggestionId: string, mode: "accept" | "dismiss") => Promise<void>
  >(async () => {});

  const applySuggestionInEditor = useCallback(
    async (suggestionId: string, mode: "accept" | "dismiss") => {
      const comment = comments.find((c) => c.id === suggestionId);
      if (!comment) throw new Error("Suggestion not found");

      beginSuggestionApplyTransition(section, suggestionId, mode);
      closeSuggestionComments([suggestionId]);

      let settled = false;
      try {
        const currentSection = sections[section] as Record<string, unknown>;
        const result =
          mode === "accept"
            ? await acceptSuggestion({
                reportId: report.id,
                section,
                comment,
                sectionContent: currentSection,
                fieldContentPath: contentPath,
                applyMode: suggestionPersistMode,
                openComments: comments.filter(
                  (c) => c.status === "open" && !c.parentId
                ),
                documentType: report.documentType,
                reportSections: sections,
                // The inline preview of a conflicted card already shows the
                // card's version replacing the current text: Apply writes that.
                force:
                  validateSuggestionLocate(comment, section, currentSection, contentPath)
                    .mergeStatus === "conflict",
              })
            : await dismissSuggestion({
                reportId: report.id,
                section,
                comment,
                sectionContent: currentSection,
                fieldContentPath: contentPath,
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
                : new SectionPersistError(0, "Save failed")
            );
          }
          if (result.reason === "placeholder_conflict") {
            throw new Error(PLACEHOLDER_CONFLICT_MESSAGE);
          }
          if (result.reason === "conflict") {
            throw new Error(SUGGESTION_CONFLICT_MESSAGE);
          }
          throw new Error("Suggestion could not be located");
        }

        const accepted =
          mode === "accept"
            ? (result as Extract<
                Awaited<ReturnType<typeof acceptSuggestion>>,
                { ok: true }
              >)
            : null;
        const dismissedSiblings = accepted?.dismissed ?? [];
        closeSuggestionComments(dismissedSiblings.map((row) => row.id));

        // Paint the applied result immediately. Preview marks live in the
        // editor, not provider state, so dismiss often has no nextSection.
        // External-value sync and the preview-strip effect both skip a
        // focused editor — the inline Ignore button leaves focus in the
        // field, which used to leave red/green markup after the widgets
        // disappeared.
        if (result.nextSection) {
          replaceSection(section, result.nextSection as unknown);
          markSectionPersisted(section, result.nextSection);
          if (accepted) {
            applyRelatedSectionUpdates(
              replaceSection,
              accepted.nextRelatedSections
            );
            for (const [related, content] of Object.entries(
              accepted.nextRelatedSections ?? {}
            )) {
              if (content) markSectionPersisted(related, content);
            }
          }
        }
        if (editor && !editor.isDestroyed && isRichField) {
          const pin: {
            pinSuggestionId: string;
            pinKind: "insert" | "delete";
          } = {
            pinSuggestionId: suggestionId,
            pinKind: mode === "dismiss" ? "delete" : "insert",
          };
          if (result.nextSection) {
            setRichEditorContentPreservingViewport(
              editor,
              getRichFieldValue(
                result.nextSection,
                contentPath,
                richFieldOptions
              ) as Content,
              pin
            );
          } else if (mode === "dismiss") {
            if (tablePreviewSuggestionIdRef.current === suggestionId) {
              setRichEditorContentPreservingViewport(
                editor,
                normalizeRichField(value, richFieldOptions) as Content,
                pin
              );
              tablePreviewSuggestionIdRef.current = null;
            } else {
              const live = editor.getJSON() as JSONContent;
              if (narrativeHasSuggestionMarks(live, suggestionId)) {
                setRichEditorContentPreservingViewport(
                  editor,
                  normalizeRichField(
                    removePendingNarrativeSuggestion(live, suggestionId),
                    richFieldOptions
                  ) as Content,
                  pin
                );
              }
            }
          }
        }
        setComments((prev) =>
          mode === "dismiss"
            ? prev.filter((c) => c.id !== suggestionId)
            : prev.map((c) => {
                if (c.id === suggestionId) {
                  return { ...c, status: "resolved" as const };
                }
                const dismissed = dismissedSiblings.find((row) => row.id === c.id);
                if (dismissed) return dismissed;
                return c;
              })
        );
        settled = true;
        // Let the accepted/dismissed value paint while preview-held is still on,
        // otherwise ending the lock in the same tick re-strips the preview.
        await afterPaint();
      } catch (err) {
        if (!settled) {
          releaseSuggestionComments([suggestionId]);
        }
        throw err;
      } finally {
        endSuggestionApplyTransition(section);
      }
    },
    [
      comments,
      report.id,
      report.documentType,
      section,
      contentPath,
      sections,
      replaceSection,
      setComments,
      suggestionPersistMode,
      editor,
      isRichField,
      richFieldOptions,
      value,
      beginSuggestionApplyTransition,
      endSuggestionApplyTransition,
      closeSuggestionComments,
      releaseSuggestionComments,
      markSectionPersisted,
    ]
  );

  useLayoutEffect(() => {
    applySuggestionInEditorRef.current = applySuggestionInEditor;
  }, [applySuggestionInEditor]);

  useEffect(() => {
    const ids = new Set<string>();
    if (activeSuggestionId) ids.add(activeSuggestionId);
    suggestionWidgetStateRef.current = {
      enabled: isRichField,
      actionableEvaluationIds: ids,
      pendingId: suggestionWidgetStateRef.current.pendingId,
      onAccept: async (id) => {
        suggestionWidgetStateRef.current.pendingId = id;
        editor?.view.dispatch(
          editor.state.tr.setMeta(suggestionActionWidgetsRefreshMeta, true)
        );
        try {
          await applySuggestionInEditorRef.current(id, "accept");
        } catch (err) {
          console.error(err);
          toast.error(
            err instanceof CommentPersistError ||
              err instanceof SectionPersistError ||
              (err instanceof Error && (err.message === PLACEHOLDER_CONFLICT_MESSAGE ||
                err.message === SUGGESTION_CONFLICT_MESSAGE))
              ? err.message
              : "Could not apply suggestion"
          );
          await refresh();
        } finally {
          suggestionWidgetStateRef.current.pendingId = null;
          editor?.view.dispatch(
            editor.state.tr.setMeta(suggestionActionWidgetsRefreshMeta, true)
          );
        }
      },
      onIgnore: async (id) => {
        suggestionWidgetStateRef.current.pendingId = id;
        editor?.view.dispatch(
          editor.state.tr.setMeta(suggestionActionWidgetsRefreshMeta, true)
        );
        try {
          await applySuggestionInEditorRef.current(id, "dismiss");
        } catch (err) {
          console.error(err);
          toast.error(
            err instanceof CommentPersistError ||
              err instanceof SectionPersistError
              ? err.message
              : "Could not dismiss suggestion"
          );
          await refresh();
        } finally {
          suggestionWidgetStateRef.current.pendingId = null;
          editor?.view.dispatch(
            editor.state.tr.setMeta(suggestionActionWidgetsRefreshMeta, true)
          );
        }
      },
    };
    editor?.view.dispatch(
      editor.state.tr.setMeta(suggestionActionWidgetsRefreshMeta, true)
    );
    // Do not depend on applySuggestionInEditor — it changes on every section
    // keystroke (sections in its closure) and a widget refresh here remounts
    // the contenteditable=false accept/ignore island, which steals the caret.
  }, [activeSuggestionId, isRichField, editor, refresh]);

  const lastPersistedJsonRef = useRef<string | null>(null);

  const applyExternalValueToEditor = useCallback(() => {
    const currentEditor = editor;
    if (!currentEditor || currentEditor.isDestroyed) return;
    const incoming = normalizeRichField(value, richFieldOptions);
    const incomingJson = JSON.stringify(incoming);
    const prevPersisted = lastPersistedJsonRef.current;
    lastPersistedJsonRef.current = incomingJson;
    const current = currentEditor.getJSON() as JSONContent;
    // Keystrokes update the editor first; parent state catches up via onUpdate.
    // Replacing the doc while focused jumps the viewport (and can land the
    // caret in a later AI suggestion span). Suggestion accept still applies
    // once the persisted value changes — not when the preview-held lock
    // first flips, which would wipe the live preview with the old snapshot.
    if (
      !shouldApplyExternalValueToEditor({
        previewHeld: isSuggestionPreviewHeld(section),
        persistedChanged:
          prevPersisted !== null && prevPersisted !== incomingJson,
        hasFocus: currentEditor.view.hasFocus(),
        docsMatchIgnoringPreview: richDocsMatchIgnoringAiPreview(
          current,
          incoming
        ),
      })
    ) {
      return;
    }
    const transition = suggestionApplyTransition[section];
    const pinSuggestionId = isSuggestionPreviewHeld(section)
      ? (transition?.gutterAnchorCommentId ?? null)
      : null;
    setRichEditorContentPreservingViewport(currentEditor, incoming as Content, {
      pinSuggestionId,
      pinKind: transition?.mode === "dismiss" ? "delete" : "insert",
    });
  }, [
    editor,
    value,
    isSuggestionPreviewHeld,
    section,
    richFieldOptions,
    suggestionApplyTransition,
  ]);

  useLayoutEffect(() => {
    applyExternalValueToEditor();
  }, [applyExternalValueToEditor]);

  const richContentKey = useMemo(
    () => (isRichField ? JSON.stringify(value) : ""),
    [isRichField, value]
  );

  const previewHeld = isRichField && isSuggestionPreviewHeld(section);
  const previewHeldMode = previewHeld
    ? suggestionApplyTransition[section]?.mode
    : undefined;

  // Narrow deps to this section only — avoid re-running when other sections change.
  const sectionContent = sections[section];

  /** Only the active suggestion may have inline marks; inject it when missing. */
  useEffect(() => {
    if (!editor || !isRichField) return;

    let json = editor.getJSON() as JSONContent;
    const canonicalJson = normalizeRichField(value, richFieldOptions) as JSONContent;
    const before = JSON.stringify(json);
    let keepPreviewId = activeSuggestionId;
    if (previewHeld) {
      keepPreviewId = suggestionApplyTransition[section]?.bridge
        ? null
        : (suggestionApplyTransition[section]?.gutterAnchorCommentId ?? null);
    }
    const needsStrip =
      collectPendingSuggestionMarkIds(json, AI_AUTHOR_ID).some(
        (id) => id !== keepPreviewId
      ) ||
      Boolean(
        tablePreviewSuggestionIdRef.current &&
          tablePreviewSuggestionIdRef.current !== activeSuggestionId
      );

    if (
      shouldSkipSuggestionDocSync({
        hasFocus: editor.view.hasFocus(),
        previewHeld,
        needsInject: Boolean(
          activeSuggestionId &&
            !narrativeHasSuggestionMarks(json, activeSuggestionId)
        ),
        hasLocalEdits: richFieldHasLocalTextEdits(json, canonicalJson),
        needsStrip,
      })
    ) {
      return;
    }

    if (previewHeld) {
      // Queue bridge: don't keep the previous suggestion marks and don't inject
      // the next one until the user jumps to it or dismisses the handoff.
      // Bulk apply/dismiss: strip every preview. The single-card accept
      // animation (red strikethrough through the green insert) must not play,
      // and comments stay "open" until the whole report batch finishes — if
      // we re-injected the first card onto already-applied text, overlapping
      // deletes would paint red across the new green run.
      if (suggestionApplyTransition[section]?.bridge) {
        json = stripPendingSuggestionsExcept(json, null);
        if (JSON.stringify(json) === before) return;
        setRichEditorContentPreservingViewport(editor, json as Content);
        return;
      }
      if (isBulkSuggestionApply(suggestionApplyTransition[section]?.mode)) {
        // Keep the live insert/delete marks. Stripping them (or CSS-hiding
        // the insert run) removes the wording until the PATCH returns.
        // Do not inject — comments stay "open" for the whole report batch.
        return;
      }
      // Keep showing the suggestion currently being applied/dismissed as-is —
      // stripping it here (before the request resolves) would flash the
      // original wording before the real result lands. Only unrelated
      // previews in this field get cleared for a calm moment.
      const lockedId = suggestionApplyTransition[section]?.gutterAnchorCommentId ?? null;
      json = stripPendingSuggestionsExcept(json, lockedId);
      if (JSON.stringify(json) === before) return;
      setRichEditorContentPreservingViewport(editor, json as Content, {
        pinSuggestionId: lockedId,
        pinKind:
          suggestionApplyTransition[section]?.mode === "dismiss"
            ? "delete"
            : "insert",
      });
      return;
    }

    if (
      tablePreviewSuggestionIdRef.current &&
      tablePreviewSuggestionIdRef.current !== activeSuggestionId
    ) {
      // Structural table previews do not use reversible suggestion marks.
      // Restore the provider-owned value before showing the next suggestion
      // (or after dismissing this one).
      json = canonicalJson;
      tablePreviewSuggestionIdRef.current = null;
    }

    json = resolveSuggestionPreviewSyncDoc({
      editorDoc: json,
      canonicalDoc: canonicalJson,
      keepMarkId: activeSuggestionId,
    });

    if (
      activeSuggestionId &&
      !narrativeHasSuggestionMarks(json, activeSuggestionId)
    ) {
      const comment = comments.find(
        (c) =>
          c.id === activeSuggestionId &&
          isAiSuggestionKind(c.kind) &&
          c.status === "open" &&
          suggestionTargetsField(section, c.contentPath, contentPath)
      );
      if (comment) {
        const validation = validateSuggestionLocate(
          comment,
          section,
          sectionContent,
          contentPath
        );
        if (validation.canPreview) {
          const record = readSuggestionRecord(comment.content);
          const mergeRecord =
            record && typeof record.intent !== "string" ? record : null;
          const richIntent =
            mergeRecord && typeof mergeRecord.intent !== "string"
              ? mergeRecord.intent
              : null;
          // A conflicted card previews what Apply anyway would write.
          const conflicted = validation.mergeStatus === "conflict";
          const resolved = mergeRecord
            ? resolveSuggestionMerge({
                section,
                comment,
                sectionContent: sectionContent as Record<string, unknown>,
                fieldContentPath: contentPath,
                force: conflicted,
              })
            : null;
          const forcedMerged =
            conflicted && resolved?.merge && typeof resolved.merge.merged !== "string"
              ? resolved.merge.merged
              : null;
          const rewritePreview = Boolean(
            resolved &&
              (resolved.wholeField ||
                resolved.operations.some((op) => op.classification === "rewrite"))
          );
          const mergeAttrs = {
            id: activeSuggestionId,
            authorId: AI_AUTHOR_ID,
            status: "pending" as const,
            createdAt: comment.createdAt,
            kind: (resolved?.wholeField ? "redraft" : "fix") as "redraft" | "fix",
          };

          const payload = parseAiFixCommentContent(comment.content);
          if (payload.drawingOperation) {
            const preview = applyDrawingOperationToDoc(
              canonicalJson,
              payload.drawingOperation
            );
            if (preview.ok) {
              json = preview.doc;
              tablePreviewSuggestionIdRef.current = activeSuggestionId;
            }
          } else if (payload.tableOperation) {
            const preview = buildTableOperationPreviewDoc(
              canonicalJson,
              payload.tableOperation,
              {
                id: activeSuggestionId,
                authorId: AI_AUTHOR_ID,
                status: "pending",
                createdAt: comment.createdAt,
                kind: "fix",
              },
              {
                section,
                targetField: contentPath,
                documentContents: documentContentsFromReportState({
                  documentType: report.documentType,
                  sections: {
                    ...sectionsRef.current,
                    [section]: sectionContent as Record<string, unknown>,
                  },
                  comments: comments.filter(
                    (c) => c.status === "open" && !c.parentId
                  ),
                  exceptCommentId: activeSuggestionId,
                }),
              }
            );
            if (preview.ok) {
              json = preview.doc;
              tablePreviewSuggestionIdRef.current = activeSuggestionId;
              if (payload.second) {
                const citeInjected = injectSuggestionMarks(
                  json,
                  {
                    anchorText: payload.second.anchorText,
                    deleteText: payload.second.deleteText,
                    insertText: payload.second.insertText,
                    scope: payload.second.scope,
                  },
                  {
                    id: activeSuggestionId,
                    authorId: AI_AUTHOR_ID,
                    status: "pending",
                    createdAt: comment.createdAt,
                    kind: "fix",
                  }
                );
                if (citeInjected.located) {
                  json = normalizeRichField(citeInjected.doc, richFieldOptions);
                }
              }
            }
          } else if (comment.kind === "ai_redraft" && richIntent) {
            json = injectMergePreview({
              current: json,
              intent: richIntent,
              operations: resolved?.operations ?? [],
              wholeField: true,
              attrs: mergeAttrs,
            });
          } else if (comment.kind === "ai_redraft") {
            const redraft = parseAiRedraftCommentContent(comment.content);
            json = buildTrackedDiffDoc(
              json,
              markdownToDoc(redraft.markdown, markdownOptions),
              {
                id: activeSuggestionId,
                authorId: AI_AUTHOR_ID,
                status: "pending",
                createdAt: comment.createdAt,
                kind: "redraft",
              }
            );
          } else if (forcedMerged) {
            json = buildTrackedDiffDoc(json, forcedMerged, mergeAttrs);
          } else if (!payload.tableOperationInvalid) {
            const edit = buildSuggestionEdit({
              anchorText: comment.anchorText,
              deleteText: payload.deleteText,
              insertText: payload.insertText,
              insertImage: payload.insertImage,
              removeImage: payload.removeImage,
              scope: payload.scope,
              second: payload.second,
              placeBeforePairedBlock: payload.placeBeforePairedBlock,
            });
            const injected = injectSuggestionMarks(json, edit, {
              id: activeSuggestionId,
              authorId: AI_AUTHOR_ID,
              status: "pending",
              createdAt: comment.createdAt,
              kind: "fix",
            });
            if (injected.located) {
              json = normalizeRichField(injected.doc, richFieldOptions);
            } else if (richIntent) {
              json = injectMergePreview({
                current: json,
                intent: richIntent,
                operations: resolved?.operations ?? [],
                wholeField: resolved?.wholeField ?? rewritePreview,
                attrs: mergeAttrs,
              });
            }
          }
        }
      }
    }

    if (JSON.stringify(json) === before) return;

    setRichEditorContentPreservingViewport(editor, json as Content);
    // Suggestion preview marks are editor-local UI. Persisting them into section
    // state makes the external-value sync immediately re-run this effect.
  }, [
    editor,
    contentPath,
    isRichField,
    activeSuggestionId,
    comments,
    richContentKey,
    previewHeld,
    section,
    sectionContent,
    report.documentType,
    suggestionApplyTransition,
    value,
    richFieldOptions,
    markdownOptions,
  ]);

  // Debounced decoration refresh — coalesces hover-driven updates to one per frame.
  const hoverRefreshFrame = useRef<number | null>(null);
  useEffect(() => {
    if (!editor) return;

    if (hoverRefreshFrame.current != null) cancelAnimationFrame(hoverRefreshFrame.current);
    hoverRefreshFrame.current = requestAnimationFrame(() => {
      hoverRefreshFrame.current = null;
      editor.view.dispatch(
        editor.state.tr.setMeta("commentRefresh", true).setMeta("addToHistory", false)
      );
    });

    return () => {
      if (hoverRefreshFrame.current != null) {
        cancelAnimationFrame(hoverRefreshFrame.current);
        hoverRefreshFrame.current = null;
      }
    };
  }, [editor, activeCommentId, filteredRanges]);

  useEffect(() => {
    if (!editor) return;
    const paint = reviewLocatePaintRef.current;
    const key =
      paint && reviewLocate
        ? `${reviewLocate.findingId}\u0000${paint.anchor}\u0000${paint.needle}\u0000${paint.occurrence ?? ""}`
        : null;
    if (key !== paintedLocateKeyRef.current) {
      paintedLocateKeyRef.current = key;
      editor.view.dispatch(
        editor.state.tr
          .setMeta(REVIEW_LOCATE_REFRESH_META, true)
          .setMeta("addToHistory", false)
      );
    }
    if (!paint) return;
    // After the section jump scrolls the heading to the top, center the phrase.
    const timer = window.setTimeout(() => {
      const mark =
        editor.view.dom.querySelector(`.${REVIEW_LOCATE_CLASS}`) ??
        editor.view.dom.querySelector(`.${REVIEW_LOCATE_BLOCK_CLASS}`);
      (mark ?? editor.view.dom).scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [editor, reviewLocate, section, contentPath]);

  useEffect(() => {
    if (!editor) return;
    editor.view.dispatch(
      editor.state.tr
        .setMeta(placeholderRefreshMeta, true)
        .setMeta("addToHistory", false)
    );
  }, [editor, focusedPanelPlaceholderId, section, contentPath]);

  useEffect(() => {
    if (!editor) return;
    editor.view.dispatch(
      editor.state.tr
        .setMeta(citationRefreshMeta, true)
        .setMeta("addToHistory", false)
    );
  }, [editor, attachments]);

  const cancelCommentCompose = useCallback(() => {
    setCommentComposing(false);
    setCommentDraft("");
    setPendingSel(null);
  }, []);

  const postInlineComment = async () => {
    if (!commentDraft.trim() || !pendingSel) return;
    const sectionId = getSectionId(section);
    const anchorText = editor?.state.doc.textBetween(pendingSel.from, pendingSel.to, " ") ?? "";
    setPosting(true);
    try {
      const res = await fetch(`/api/reports/${report.id}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: commentDraft.trim(),
          section,
          sectionId,
          contentPath,
          anchorText,
          fromPos: pendingSel.from,
          toPos: pendingSel.to,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error(err.error ?? "Failed to post comment");
        return;
      }
      const data = await res.json();
      setComments((prev) => [...prev, data.comment]);
      setActiveCommentId(data.comment.id);
      setCommentComposing(false);
      setPendingSel(null);
      toast.success("Comment added");
    } finally {
      setPosting(false);
    }
  };

  const inactiveSuggestionCss = isRichField
    ? buildInactiveSuggestionCss(activeSuggestionId)
    : "";

  const commentCanvasPane =
    editor?.view.dom.closest<HTMLElement>("[data-canvas-pane]") ?? null;
  const commentBubbleOptions = useMemo(() => {
    const boundary = commentCanvasPane ?? undefined;
    return {
      strategy: "fixed" as const,
      placement: "right-end" as const,
      offset: 10,
      flip: boundary ? { boundary, padding: 8 } : true,
      shift: boundary ? { boundary, padding: 8 } : { padding: 8 },
      // Hide when the selection is clipped by the canvas. Otherwise shift
      // pins the chip to the viewport edge — over the app header.
      hide: {
        strategy: "referenceHidden" as const,
        ...(boundary ? { boundary } : {}),
      },
      scrollTarget: commentCanvasPane ?? window,
    };
  }, [commentCanvasPane]);

  return (
    <div className={className}>
      {inactiveSuggestionCss ? (
        <style dangerouslySetInnerHTML={{ __html: inactiveSuggestionCss }} />
      ) : null}
      {label ? (
        <div className="mb-1.5 flex flex-wrap items-center gap-2">
          <Label>{label}</Label>
        </div>
      ) : null}

      {editor && editable && activeEditorKey === thisEditorKey && (
        <FloatingMenu
          editor={editor}
          pluginKey={`tableEditFloatingMenu:${thisEditorKey}`}
          updateDelay={50}
          appendTo={() => document.body}
          // Canvas panes are z-10. TipTap portals this node onto document.body
          // with position:absolute and no default z-index, so it otherwise
          // paints under the editor. ELR table-only fields make that obvious:
          // there is no prose above the matrix, flip overlays the table, and
          // the toolbar looks missing.
          className="z-50"
          options={{
            strategy: "fixed",
            placement: "top-start",
            offset: 10,
            flip: true,
            shift: { padding: 8 },
            scrollTarget:
              editor.view.dom.closest<HTMLElement>("[data-canvas-pane]") ??
              window,
          }}
          shouldShow={({ editor: ed }) =>
            ed.isEditable &&
            ed.isActive("table") &&
            ed.view.hasFocus() &&
            !commentComposing
          }
        >
          <TableEditToolbar editor={editor} />
        </FloatingMenu>
      )}

      {editor && (
        <BubbleMenu
          editor={editor}
          appendTo={() => document.body}
          className="z-50"
          options={commentBubbleOptions}
          shouldShow={({ editor: ed, state }) => {
            const pane = ed.view.dom.closest<HTMLElement>("[data-canvas-pane]");
            const bounds = (pane ?? ed.view.dom).getBoundingClientRect();
            let anchorIntersectsPane = false;
            if (!state.selection.empty) {
              try {
                anchorIntersectsPane = rectIntersectsBounds(
                  posToDOMRect(ed.view, state.selection.from, state.selection.to),
                  bounds
                );
              } catch {
                anchorIntersectsPane = false;
              }
            }
            return shouldShowSelectionCommentBubble({
              canInlineComment,
              editable: ed.isEditable,
              composing: commentComposing,
              editorFocused: ed.view.hasFocus(),
              selectionEmpty: state.selection.empty,
              overPlaceholder: isSelectionOverPlaceholder(state),
              paneActive:
                pane == null || pane.getAttribute("data-canvas-pane") === "active",
              anchorIntersectsPane,
            });
          }}
        >
          <div
            className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-2 shadow-lg z-50"
            onMouseDown={(e) => e.preventDefault()}
          >
            {!commentComposing ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onMouseDown={(e) => {
                  e.preventDefault();
                  if (!editor) return;
                  const { from, to } = editor.state.selection;
                  if (from === to) return;
                  setPendingSel({ from, to });
                  setCommentDraft("");
                  setCommentComposing(true);
                }}
              >
                <MessageSquarePlus className="size-3" />
                Comment on selection
              </Button>
            ) : (
              <div className="flex flex-col gap-2 w-[min(280px,calc(100vw-2rem))]">
                <span className="text-xs font-medium text-[var(--foreground)]">
                  Comment
                </span>
                <Textarea
                  value={commentDraft}
                  onChange={(e) => setCommentDraft(e.target.value)}
                  placeholder="Write your comment…"
                  className="min-h-[72px] text-sm bg-[var(--input)] resize-y"
                  maxLength={1024}
                  autoFocus
                />
                <div className="flex items-center justify-between gap-2">
                  <span className={cn(
                    "text-[10px] tabular-nums",
                    commentDraft.length > 960 ? "text-red-500" : "text-[var(--muted-foreground)]"
                  )}>
                    {commentDraft.length}/1024
                  </span>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={cancelCommentCompose}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={postInlineComment}
                      disabled={posting || !commentDraft.trim() || commentDraft.length > 1024}
                    >
                      {posting ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : (
                        "Post"
                      )}
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </BubbleMenu>
      )}

      <TiptapEditorContextMenu
        editor={editor}
        editable={editable}
        reportId={report.id}
      >
        <div
          className={cn(
            "min-w-0 max-w-full overflow-x-auto overscroll-x-contain text-sm leading-relaxed",
            chrome === "page"
              ? "bg-transparent"
              : "rounded-md border border-[var(--border)] bg-[var(--input)] px-3 py-2 focus-within:ring-2 focus-within:ring-[var(--ring)]",
            compact
              ? "[&_.ProseMirror]:min-h-0 [&_.ProseMirror>p.is-empty:last-child]:hidden [&_.ProseMirror_table]:my-0"
              : chrome === "page"
                ? "[&_.ProseMirror]:min-h-[calc(var(--generic-page-height)-2*var(--generic-page-margin))]"
                : "min-h-[200px] [&_.ProseMirror]:min-h-[180px]",
            "[&_.ProseMirror]:outline-none",
            "[&_.tiptap-image-inline]:my-1 [&_.tiptap-image-inline]:max-w-full [&_.tiptap-image-inline]:h-auto [&_.tiptap-image-inline]:rounded-sm",
            "[&_.tiptap-math-block]:my-2",
            !editable && "opacity-90",
            previewHeld &&
              !isBulkSuggestionApply(previewHeldMode) &&
              "suggestion-field-settling"
          )}
          data-field-anchor={`${section}.${contentPath}`}
          data-editor-chrome={chrome}
          data-active-suggestion-id={activeSuggestionId ?? ""}
          data-suggestion-preview-held={previewHeldMode}
          {...(chrome === "page" ? { "aria-label": "Document body" } : {})}
        >
          {editor ? (
            <TableRefFieldContext value={{ section, targetField: contentPath }}>
              <EditorContent editor={editor} />
            </TableRefFieldContext>
          ) : null}
        </div>
      </TiptapEditorContextMenu>

    </div>
  );
}
