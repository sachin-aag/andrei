"use client";

import {
  type RefObject,
  ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  useReportComments,
  useReportData,
  useReportEditorTick,
  useReportEditors,
  useReportEvaluations,
} from "@/providers/report-provider";
import { CommentCard } from "./comment-card";
import { SectionCommentComposer } from "./section-comment-composer";
import { SectionSuggestionCard } from "@/components/report/suggestion-card";
import {
  evaluatableSectionKeys,
  suggestionCardSectionKeys,
} from "@/lib/ai/criteria-view";
import { isRichTargetField } from "@/lib/ai/suggest-target-fields";
import {
  effectivePlainTextContentPath,
  suggestionFieldAnchorKey,
} from "@/lib/suggestions/resolve-suggestion-field-path";
import {
  suggestionDeleteMarkName,
  suggestionInsertMarkName,
} from "@/lib/tiptap/suggestion-marks";
import { gutterAnchorIdForComment } from "@/lib/comments/navigate";
import {
  GUTTER_CARD_HEIGHT_FALLBACK_PX,
  packGutterAnchors,
  sectionOverflowPx,
  stickyGutterCardTop,
  suggestionAnchorY,
  suggestionFieldGutterLayout,
  suggestionGutterAnchorId,
} from "@/lib/suggestions/navigate-suggestion";
import { cn } from "@/lib/utils";
import { useUserDirectory } from "@/providers/user-directory-provider";
import type { Editor } from "@tiptap/react";
import type { CommentRecord } from "@/types/report";
import type { SectionType } from "@/db/schema";

export type GutterAnchor = {
  /** Stable id: comment id, `composer:<section>`, `unanchored:<commentId>`, or `overflow:<section>`. */
  id: string;
  type:
    | "comment"
    | "composer"
    | "field-comment"
    | "unanchored-comment"
    | "suggestion";
  desiredTop: number;
  /** When true, desiredTop is the vertical center of a compact field (card is centered on it). */
  valignCenter?: boolean;
  section?: SectionType;
  comment?: CommentRecord;
};

const HEIGHT_EPSILON = 2;

function measureCardHeights(
  anchors: GutterAnchor[],
  cardRefs: RefObject<Record<string, HTMLDivElement | null>>,
  prev: Record<string, number>
): Record<string, number> {
  const next: Record<string, number> = {};
  let changed = false;

  for (const a of anchors) {
    const el = cardRefs.current[a.id];
    const h = el?.getBoundingClientRect().height ?? prev[a.id];
    if (h == null) continue;
    next[a.id] = h;
    if (Math.abs((prev[a.id] ?? 0) - h) > HEIGHT_EPSILON) {
      changed = true;
    }
  }

  if (!changed && Object.keys(prev).length === Object.keys(next).length) {
    return prev;
  }
  return next;
}

function connectorLinesEqual(
  a: { id: string; y: number }[],
  b: { id: string; y: number }[]
) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].id !== b[i].id || Math.abs(a[i].y - b[i].y) > 1) {
      return false;
    }
  }
  return true;
}

function findVerticalScrollParent(el: HTMLElement): HTMLElement {
  let node: HTMLElement | null = el.parentElement;
  while (node) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === "auto" || overflowY === "scroll") return node;
    node = node.parentElement;
  }
  return document.scrollingElement instanceof HTMLElement
    ? document.scrollingElement
    : document.documentElement;
}

function stickyTopsEqual(
  a: Record<string, number>,
  b: Record<string, number>
): boolean {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  for (const key of keys) {
    if (!(key in b) || Math.abs(a[key]! - b[key]!) > 0.5) return false;
  }
  return true;
}

function queryFieldAnchor(section: SectionType, contentPath: string): HTMLElement | null {
  const css = globalThis.CSS;
  const value = `${section}.${contentPath}`;
  const escaped = css?.escape ? css.escape(value) : value.replace(/"/g, '\\"');
  return document.querySelector<HTMLElement>(`[data-field-anchor="${escaped}"]`);
}

function findSuggestionMarkPos(editor: Editor, markId: string): number | null {
  let found: number | null = null;
  editor.state.doc.descendants((node, pos) => {
    if (found != null) return false;
    if (node.type.name === "imageInline") {
      const suggestionId = node.attrs.suggestionId as string | null | undefined;
      if (suggestionId === markId) {
        found = pos;
        return false;
      }
      return true;
    }
    if (!node.isText || !node.marks?.length) return;
    for (const mark of node.marks) {
      const attrs = mark.attrs as { id?: string | null } | undefined;
      if (attrs?.id === markId) {
        found = pos;
        return false;
      }
    }
  });
  return found;
}

function findSuggestionMarkRange(
  editor: Editor,
  markId: string
): { from: number; to: number } | null {
  let from: number | null = null;
  let to: number | null = null;
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "imageInline") {
      const suggestionId = node.attrs.suggestionId as string | null | undefined;
      if (suggestionId === markId) {
        from = from === null ? pos : Math.min(from, pos);
        to = to === null ? pos + node.nodeSize : Math.max(to, pos + node.nodeSize);
      }
      return true;
    }
    if (!node.isText || !node.marks?.length) return;
    const len = node.text?.length ?? 0;
    for (const mark of node.marks) {
      const attrs = mark.attrs as { id?: string | null } | undefined;
      if (attrs?.id !== markId) continue;
      if (
        mark.type.name !== suggestionInsertMarkName &&
        mark.type.name !== suggestionDeleteMarkName
      ) {
        continue;
      }
      from = from === null ? pos : Math.min(from, pos);
      to = to === null ? pos + len : Math.max(to, pos + len);
    }
  });
  if (from === null || to === null) return null;
  return { from, to };
}

function suggestionAnchorYInEditor(
  editor: Editor,
  markId: string,
  containerTop: number,
  fromPos?: number | null
): number | null {
  const view = editor.view;
  const markEl = view.dom.querySelector<HTMLElement>(
    `[data-eval-id="${CSS.escape(markId)}"]`
  );
  if (markEl) {
    return suggestionAnchorY(markEl.getBoundingClientRect().top, containerTop);
  }
  const docSize = view.state.doc.content.size;
  const range = findSuggestionMarkRange(editor, markId);
  if (range) {
    const safeFrom = Math.max(0, Math.min(range.from, docSize));
    try {
      return suggestionAnchorY(view.coordsAtPos(safeFrom).top, containerTop);
    } catch {
      // fall through
    }
  }
  const pos =
    fromPos != null
      ? Math.max(0, Math.min(fromPos, docSize))
      : findSuggestionMarkPos(editor, markId);
  if (pos == null) return null;
  try {
    return suggestionAnchorY(view.coordsAtPos(pos).top, containerTop);
  } catch {
    return null;
  }
}

function queryFieldAnchorKey(anchorKey: string): HTMLElement | null {
  const css = globalThis.CSS;
  const escaped = css?.escape ? css.escape(anchorKey) : anchorKey.replace(/"/g, '\\"');
  return document.querySelector<HTMLElement>(`[data-field-anchor="${escaped}"]`);
}

type Props = {
  onSectionOverflow?: (overflows: Record<SectionType, number>) => void;
};

/**
 * Right-margin gutter (Word/Google-Docs style) that lays out comment threads
 * and AI suggestion cards aligned to their inline anchor in the document.
 *
 * Positioning math: for each anchor we compute its top relative to the gutter
 * container (which sits inside the same scrollable area as the document). A
 * greedy top-down packer then pushes overlapping cards downward so they never
 * overlap.
 */
export function MarginGutter({ onSectionOverflow }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const { report, workspaceMode, currentUserId } = useReportData();
  const evaluatableSections = useMemo(
    () => evaluatableSectionKeys(report.documentType),
    [report.documentType]
  );
  const suggestionCardSections = useMemo(
    () =>
      suggestionCardSectionKeys(report.documentType, {
        metadata: report.metadata as Record<string, unknown> | null,
      }),
    [report.documentType, report.metadata]
  );
  const {
    comments,
    activeCommentId,
    activeAnchorId,
    setActiveAnchorId,
    setActiveCommentId,
    hoveredCommentIds,
  } = useReportComments();
  const { getEditor } = useReportEditors();
  const editorTick = useReportEditorTick();
  const {
    evaluations,
    gutterSuggestionCommentForSection,
    suggestionApplyTransition,
  } = useReportEvaluations();
  const [layoutVersion, setLayoutVersion] = useState(0);
  const [cardHeights, setCardHeights] = useState<Record<string, number>>({});
  const cardHeightsRef = useRef<Record<string, number>>({});
  const [anchors, setAnchors] = useState<GutterAnchor[]>([]);
  const [connectorLines, setConnectorLines] = useState<{ id: string; y: number }[]>([]);
  const connectorLinesRef = useRef<{ id: string; y: number }[]>([]);
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [bridgeStickyTops, setBridgeStickyTops] = useState<Record<string, number>>(
    {}
  );

  const { getUser } = useUserDirectory();
  const isManager = getUser(currentUserId)?.role === "manager";
  const isAuthor = currentUserId === report.authorId;
  const canComment =
    (isManager && workspaceMode === "review" && (report.status === "submitted" || report.status === "in_review")) ||
    (isAuthor && (report.status === "draft" || report.status === "submitted" || report.status === "in_review"));

  // The gutter and document live in the same scroll container, so relative anchor
  // offsets do not change while scrolling. Recompute for mount/resize/layout
  // changes only; scroll-frame updates make the rail visibly flicker.
  useEffect(() => {
    let frame: number | null = null;
    const requestLayout = () => {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        setLayoutVersion((n) => n + 1);
      });
    };

    requestLayout();
    window.addEventListener("resize", requestLayout);
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(requestLayout)
        : null;
    if (containerRef.current) observer?.observe(containerRef.current);
    const rail = containerRef.current?.closest("[aria-label='Review margin']");
    if (rail instanceof HTMLElement) observer?.observe(rail);

    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", requestLayout);
    };
  }, []);

  useLayoutEffect(() => {
    void layoutVersion;
    void editorTick;
    const container = containerRef.current;
    if (!container) {
      setAnchors([]);
      return;
    }
    const containerTop = container.getBoundingClientRect().top;

    const result: GutterAnchor[] = [];

    // 1. Section composer cards pinned at the top of each section.
    if (canComment) {
      for (const section of evaluatableSections) {
        const heading = document.getElementById(section);
        if (!heading) continue;
        const top = heading.getBoundingClientRect().top - containerTop;
        result.push({
          id: `composer:${section}`,
          type: "composer",
          desiredTop: top,
          section,
        });
      }
    }

    // 2. Comments — editor comments use Tiptap coords, field comments use
    // form-control anchors, and fully unanchored comments go to the section header.
    // Filter out AI comments — they are no longer shown as gutter cards.
    for (const c of comments) {
      if (c.parentId) continue;
      if ((c.kind ?? "human").startsWith("ai_")) continue;
      const isEditorAnchored =
        c.section &&
        c.contentPath &&
        c.fromPos != null &&
        c.toPos != null;
      const fieldAnchor =
        c.section && c.contentPath && !isEditorAnchored
          ? queryFieldAnchor(c.section as SectionType, c.contentPath)
          : null;

      if (isEditorAnchored) {
        const editor = getEditor(c.section as SectionType, c.contentPath as string);
        if (!editor) continue;
        const view = editor.view;
        const docSize = view.state.doc.content.size;
        const safeFrom = Math.max(0, Math.min(c.fromPos!, docSize));
        try {
          const coords = view.coordsAtPos(safeFrom);
          const top = coords.top - containerTop;
          result.push({
            id: c.id,
            type: "comment",
            desiredTop: top,
            section: c.section as SectionType,
            comment: c,
          });
        } catch {
          // ignore positioning errors (doc may have shrunk below this pos)
        }
      } else if (fieldAnchor && c.section) {
        const top = fieldAnchor.getBoundingClientRect().top - containerTop;
        result.push({
          id: `field:${c.id}`,
          type: "field-comment",
          desiredTop: top,
          section: c.section,
          comment: c,
        });
      } else if (c.section) {
        const heading = document.getElementById(c.section);
        if (!heading) continue;
        const top = heading.getBoundingClientRect().top - containerTop;
        result.push({
          id: `unanchored:${c.id}`,
          type: "unanchored-comment",
          desiredTop: top + 28, // below the composer card
          section: c.section,
          comment: c,
        });
      }
    }

    // 3. Active AI suggestion cards — aligned to the first line of the
    //    highlight (not the midpoint of a tall redraft). Compact plain-text
    //    fields still center. During a queue bridge, park at the previous
    //    card's Y; scroll clamping (below) keeps "Go to next" in the
    //    scrollport until the user jumps (this section or another) or dismisses.
    for (const section of suggestionCardSections) {
      const active = gutterSuggestionCommentForSection(section);
      if (!active) continue;

      const parkCenterY = suggestionApplyTransition[section]?.parkCenterY;
      if (parkCenterY != null) {
        result.push({
          id: `suggestion:${section}`,
          type: "suggestion",
          desiredTop: parkCenterY,
          valignCenter: true,
          section,
          comment: active,
        });
        continue;
      }

      // Resolve legacy paths so the card sits on the box that previews it.
      const contentPath = effectivePlainTextContentPath(section, active.contentPath);
      let desiredTop: number | null = null;
      let valignCenter = false;

      if (isRichTargetField(section, contentPath)) {
        const editor = getEditor(section, contentPath);
        if (editor) {
          desiredTop = suggestionAnchorYInEditor(
            editor,
            active.id,
            containerTop,
            active.fromPos
          );
        }
      }

      if (desiredTop == null) {
        const anchorKey = suggestionFieldAnchorKey(section, active.contentPath);
        const fieldEl = queryFieldAnchorKey(anchorKey);
        if (fieldEl) {
          const layout = suggestionFieldGutterLayout(
            fieldEl.getBoundingClientRect(),
            containerTop
          );
          desiredTop = layout.desiredTop;
          valignCenter = layout.valignCenter;
        }
      }

      if (desiredTop == null) {
        const heading = document.getElementById(section);
        if (heading) {
          desiredTop = suggestionAnchorY(
            heading.getBoundingClientRect().top,
            containerTop
          );
        }
      }

      if (desiredTop == null) continue;

      result.push({
        id: `suggestion:${section}`,
        type: "suggestion",
        desiredTop,
        valignCenter,
        section,
        comment: active,
      });
    }

    setAnchors(result.sort((a, b) => a.desiredTop - b.desiredTop));
  }, [
    comments,
    evaluations,
    gutterSuggestionCommentForSection,
    suggestionApplyTransition,
    getEditor,
    editorTick,
    layoutVersion,
    canComment,
    evaluatableSections,
    suggestionCardSections,
  ]);

  // Keep a parked queue-bridge card inside the scrollport. Other gutter
  // anchors stay document-relative — only this handoff follows the user.
  const bridgedSections = useMemo(
    () =>
      (Object.keys(suggestionApplyTransition) as SectionType[]).filter(
        (section) =>
          suggestionApplyTransition[section]?.bridge &&
          suggestionApplyTransition[section]?.parkCenterY != null
      ),
    [suggestionApplyTransition]
  );
  if (bridgedSections.length === 0 && Object.keys(bridgeStickyTops).length > 0) {
    setBridgeStickyTops({});
  }

  useEffect(() => {
    if (bridgedSections.length === 0) return;

    const container = containerRef.current;
    if (!container) return;
    const scrollParent = findVerticalScrollParent(container);

    let frame: number | null = null;
    const update = () => {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        const containerTop = container.getBoundingClientRect().top;
        const port = scrollParent.getBoundingClientRect();
        const next: Record<string, number> = {};
        for (const section of bridgedSections) {
          const parkCenterY = suggestionApplyTransition[section]?.parkCenterY;
          if (parkCenterY == null) continue;
          const id = suggestionGutterAnchorId(section);
          next[id] = stickyGutterCardTop({
            parkCenterY,
            cardHeight:
              cardHeightsRef.current[id] ?? GUTTER_CARD_HEIGHT_FALLBACK_PX,
            containerTop,
            viewportTop: port.top,
            viewportBottom: port.bottom,
          });
        }
        setBridgeStickyTops((prev) => (stickyTopsEqual(prev, next) ? prev : next));
      });
    };

    update();
    scrollParent.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      scrollParent.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [suggestionApplyTransition, bridgedSections]);

  // Pack per section so a tall draft in Purpose cannot shove Deviations
  // into empty space below its field. Section overflow padding keeps
  // neighbouring sections from colliding.
  const packed = useMemo(
    () => packGutterAnchors(anchors, cardHeights),
    [anchors, cardHeights]
  );

  // Section height overflow: after packing, compute how far cards extend
  // below each section's natural bottom and report the delta so the workspace
  // can apply padding to prevent overlap with the next section.
  const lastOverflowRef = useRef<Record<string, number>>({});
  useEffect(() => {
    if (!onSectionOverflow) return;
    const container = containerRef.current;
    if (!container) return;
    const containerTop = container.getBoundingClientRect().top;

    const overflows: Record<string, number> = {};
    for (const section of suggestionCardSections) {
      const sectionEl = document.getElementById(section);
      if (!sectionEl) continue;
      const cardsInSection = packed.filter((c) => c.section === section);
      if (cardsInSection.length === 0) continue;
      const maxCardBottom = Math.max(
        ...cardsInSection.map((c) => c.top + (cardHeights[c.id] ?? 80))
      );
      // The workspace writes this padding back onto the section as an inline
      // style, so it is the one part of the rect that must not count towards
      // the section's own height.
      const delta = sectionOverflowPx({
        sectionBottom: sectionEl.getBoundingClientRect().bottom - containerTop,
        appliedPaddingPx: parseFloat(sectionEl.style.paddingBottom) || 0,
        maxCardBottom,
      });
      if (delta > 0) {
        overflows[section] = delta;
      }
    }

    // Deduplicate: skip the callback when overflow values haven't meaningfully
    // changed. Without this guard, section minHeight adjustments cause DOM
    // resizes that feed back through the ResizeObserver → anchor recomputation
    // → re-pack → overflow effect loop, hitting React's update depth limit.
    const prev = lastOverflowRef.current;
    const keys = new Set([...Object.keys(prev), ...Object.keys(overflows)]);
    let changed = false;
    for (const k of keys) {
      if (Math.abs((prev[k] ?? 0) - (overflows[k] ?? 0)) >= 2) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    lastOverflowRef.current = overflows;

    onSectionOverflow(overflows as Record<SectionType, number>);
  }, [packed, cardHeights, onSectionOverflow, suggestionCardSections]);

  // Measure card heights once they render so the packer knows actual sizes.
  // Depends on anchors only — not packed (packed changes when heights update).
  useLayoutEffect(() => {
    const next = measureCardHeights(anchors, cardRefs, cardHeightsRef.current);
    if (next === cardHeightsRef.current) return;
    cardHeightsRef.current = next;
    setCardHeights(next);
  }, [anchors]);

  useEffect(() => {
    if (typeof ResizeObserver === "undefined") return;

    let frame: number | null = null;
    const measure = () => {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        const next = measureCardHeights(anchors, cardRefs, cardHeightsRef.current);
        if (next === cardHeightsRef.current) return;
        cardHeightsRef.current = next;
        setCardHeights(next);
      });
    };

    const observer = new ResizeObserver(measure);
    for (const a of anchors) {
      const el = cardRefs.current[a.id];
      if (el) observer.observe(el);
    }
    measure();

    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [anchors]);

  const repliesByParent = useMemo(() => {
    const m = new Map<string, CommentRecord[]>();
    for (const c of comments) {
      if (!c.parentId) continue;
      const arr = m.get(c.parentId) ?? [];
      arr.push(c);
      m.set(c.parentId, arr);
    }
    for (const arr of m.values()) {
      arr.sort(
        (a, b) =>
          new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      );
    }
    return m;
  }, [comments]);

  // Auto-scroll the gutter so hovered cards are visible.
  useEffect(() => {
    if (hoveredCommentIds.length === 0) return;
    const firstId = hoveredCommentIds[0];
    const el = cardRefs.current[firstId];
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [hoveredCommentIds]);

  // Keep the active comment card in view after sidebar "Open" / focus requests.
  // Uses instant scroll with block:"nearest" so it doesn't compete with the
  // smooth scroll that jumpToComment drives from report-workspace.
  // Do not depend on `anchors` — typing with an AI suggestion recomputes
  // card Y every keystroke and scrollIntoView jumps the shared document
  // viewport.
  const commentsRef = useRef(comments);
  useEffect(() => {
    commentsRef.current = comments;
  }, [comments]);
  useEffect(() => {
    if (!activeCommentId) return;
    const root = commentsRef.current.find(
      (c) => c.id === activeCommentId && !c.parentId
    );
    if (!root) return;

    const gutterId = gutterAnchorIdForComment(root);
    const frame = requestAnimationFrame(() => {
      const el =
        cardRefs.current[gutterId] ?? cardRefs.current[activeCommentId];
      el?.scrollIntoView({ block: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
  }, [activeCommentId]);

  const activate = (a: GutterAnchor) => {
    setActiveAnchorId(a.id);
    if (a.type === "comment" && a.comment) {
      setActiveCommentId(a.comment.id);
    } else if (a.type === "field-comment" && a.comment) {
      setActiveCommentId(a.comment.id);
    } else if (a.type === "unanchored-comment" && a.comment) {
      setActiveCommentId(a.comment.id);
    } else if (a.type === "suggestion" && a.comment) {
      setActiveCommentId(a.comment.id);
    } else {
      setActiveCommentId(null);
    }
  };

  useLayoutEffect(() => {
    const ids = new Set<string>();
    if (activeAnchorId) ids.add(activeAnchorId);
    for (const id of hoveredCommentIds) ids.add(id);
    if (ids.size === 0) {
      if (connectorLinesRef.current.length === 0) return;
      queueMicrotask(() => {
        connectorLinesRef.current = [];
        setConnectorLines([]);
      });
      return;
    }

    const container = containerRef.current;
    if (!container) {
      if (connectorLinesRef.current.length === 0) return;
      queueMicrotask(() => {
        connectorLinesRef.current = [];
        setConnectorLines([]);
      });
      return;
    }
    const containerRect = container.getBoundingClientRect();

    const lines: { id: string; y: number }[] = [];
    for (const a of packed) {
      if (!ids.has(a.id) && !(a.comment && ids.has(a.comment.id))) continue;
      if (a.type !== "comment" || !a.comment) continue;
      const cardEl = cardRefs.current[a.id];
      if (!cardEl) continue;
      const cardRect = cardEl.getBoundingClientRect();
      const y = cardRect.top - containerRect.top + cardRect.height / 2;
      lines.push({ id: a.id, y });
    }
    if (connectorLinesEqual(connectorLinesRef.current, lines)) return;
    queueMicrotask(() => {
      connectorLinesRef.current = lines;
      setConnectorLines(lines);
    });
  }, [packed, activeAnchorId, hoveredCommentIds]);

  return (
    <div ref={containerRef} className="relative w-full" aria-label="Margin notes">
      {connectorLines.length > 0 && (
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          style={{ overflow: "visible" }}
          aria-hidden
        >
          {connectorLines.map((c) => (
            <line
              key={c.id}
              x1={-12}
              y1={c.y}
              x2={0}
              y2={c.y}
              stroke="rgb(245 158 11 / 0.5)"
              strokeWidth={1.5}
              strokeDasharray="4 3"
            />
          ))}
        </svg>
      )}
      {packed.map((a) => {
        let node: ReactNode = null;
        const isActive = activeAnchorId === a.id || activeAnchorId === a.comment?.id;
        const isBridgeCard =
          a.type === "suggestion" &&
          a.section != null &&
          suggestionApplyTransition[a.section]?.bridge != null;

        if (a.type === "composer" && a.section) {
          node = <SectionCommentComposer section={a.section} />;
        } else if (a.type === "suggestion" && a.section) {
          node = (
            <div
              className={cn(isActive && "rounded-md ring-1 ring-violet-400/40")}
              onPointerDown={() => activate(a)}
            >
              <SectionSuggestionCard section={a.section} />
            </div>
          );
        } else if (a.type !== "composer" && a.comment) {
          const replies = repliesByParent.get(a.comment.id) ?? [];
          node = (
            <CommentCard
              root={a.comment}
              replies={replies}
              active={isActive}
              onActivate={() => activate(a)}
            />
          );
        }

        return (
          <div
            key={a.id}
            data-gutter-anchor-id={a.id}
            ref={(el) => {
              cardRefs.current[a.id] = el;
            }}
            className={cn("absolute left-0 right-0 px-1", isBridgeCard && "z-20")}
            style={{
              top: `${Math.max(0, bridgeStickyTops[a.id] ?? a.top)}px`,
            }}
          >
            {node}
          </div>
        );
      })}
    </div>
  );
}
