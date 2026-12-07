/**
 * Write `target` over `current` as tracked changes that cover only what
 * changed. Pure and isomorphic.
 *
 * `current` is the stored field: live text plus revision history (accepted
 * inserts and deletes from earlier Applies). `target` is the new live text.
 * The diff runs on the live view of both, then lands on the stored doc:
 *  - unchanged blocks and words keep their stored nodes, history included
 *  - removed words / blocks get a delete mark (the text stays, struck)
 *  - new words / blocks are inserted with an insert mark
 *  - accepted deletions already in `current` pass through untouched
 *
 * Applying it twice never duplicates text: the struck copy is history, so it
 * is invisible to the next diff.
 */
import type { JSONContent } from "@tiptap/core";
import { isAcceptedDeletion, liveView } from "@/lib/tiptap/live-view";
import {
  suggestionDeleteMarkName,
  suggestionInsertMarkName,
} from "@/lib/tiptap/suggestion-marks";
import { isMathAtomNode } from "@/lib/tiptap/math-anchor";
import { isTableRefNode } from "@/lib/tiptap/table-ref-markdown";
import type { InjectAttrs } from "@/lib/suggestions/locator";
import { lcsPairs } from "@/lib/suggestions/three-way-merge";

/** Larger word grids fall back to a block-level strike + insert. */
const MAX_WORD_GRID = 2_000_000;
/** Blocks that share fewer words than this are a remove + insert, not an edit. */
const MIN_PAIR_SIMILARITY = 0.3;

const INLINE_CONTAINERS = new Set(["paragraph", "heading", "codeBlock"]);
const BLOCK_CONTAINERS = new Set([
  "table",
  "tableRow",
  "tableCell",
  "tableHeader",
  "bulletList",
  "orderedList",
  "listItem",
  "blockquote",
]);

const WORD_TOKEN_RE = /\n|[^\S\n]+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu;

type Marks = NonNullable<JSONContent["marks"]>;

function isSuggestionMark(mark: Marks[number]): boolean {
  return mark.type === suggestionInsertMarkName || mark.type === suggestionDeleteMarkName;
}

function formattingMarks(node: JSONContent): Marks {
  return (node.marks ?? []).filter((m) => !isSuggestionMark(m));
}

function isMarkHost(node: JSONContent): boolean {
  return node.type === "text" || isTableRefNode(node) || isMathAtomNode(node);
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Content identity, ignoring suggestion marks (history is not content). */
function nodeKey(node: JSONContent): string {
  if (node.type === "text") {
    return `t:${node.text ?? ""}:${JSON.stringify(formattingMarks(node))}`;
  }
  const children = joinText(node.content ?? []).map(nodeKey);
  return `${node.type}:${JSON.stringify(node.attrs ?? {})}[${children.join(",")}]`;
}

function liveKey(node: JSONContent): string {
  return nodeKey(liveView(node));
}

function withMark(node: JSONContent, attrs: InjectAttrs, type: string): JSONContent {
  const next = clone(node);
  if (!isMarkHost(next)) return next;
  const marks = next.marks ?? [];
  // One mark of a type per node: an existing delete (e.g. a human's pending
  // one) already says "deleted"; an existing insert is history we keep.
  if (type === suggestionDeleteMarkName && marks.some((m) => m.type === type)) return next;
  next.marks = [...marks.filter((m) => m.type !== type), { type, attrs: { ...attrs } }];
  return next;
}

function insertedCopy(node: JSONContent, attrs: InjectAttrs): JSONContent {
  const next = clone(node);
  const visit = (n: JSONContent): JSONContent => {
    if (isMarkHost(n)) {
      const marks = formattingMarks(n);
      return {
        ...n,
        marks: [...marks, { type: suggestionInsertMarkName, attrs: { ...attrs } }],
      };
    }
    return n.content ? { ...n, content: n.content.map(visit) } : n;
  };
  return visit(next);
}

/** Strike every live inline node in a block; history passes through. */
function deletedCopy(node: JSONContent, attrs: InjectAttrs): JSONContent {
  const visit = (n: JSONContent): JSONContent => {
    if (isAcceptedDeletion(n)) return n;
    if (isMarkHost(n)) return withMark(n, attrs, suggestionDeleteMarkName);
    return n.content ? { ...n, content: n.content.map(visit) } : n;
  };
  return visit(clone(node));
}

function joinText(nodes: readonly JSONContent[]): JSONContent[] {
  const out: JSONContent[] = [];
  for (const node of nodes) {
    const last = out[out.length - 1];
    if (
      node.type === "text" &&
      last?.type === "text" &&
      JSON.stringify(last.marks ?? []) === JSON.stringify(node.marks ?? [])
    ) {
      out[out.length - 1] = { ...last, text: `${last.text ?? ""}${node.text ?? ""}` };
    } else {
      out.push(node);
    }
  }
  return out.map((n) => {
    if (n.type === "text" && n.marks && n.marks.length === 0) {
      const { marks: _marks, ...rest } = n;
      return rest;
    }
    return n;
  });
}

type Token = { key: string; node: JSONContent; hidden: boolean; space: boolean };

function tokens(nodes: readonly JSONContent[], keepHidden: boolean): Token[] {
  const out: Token[] = [];
  for (const node of nodes) {
    if (isAcceptedDeletion(node)) {
      if (keepHidden) out.push({ key: "", node, hidden: true, space: false });
      continue;
    }
    if (node.type === "text") {
      const marks = JSON.stringify(formattingMarks(node));
      for (const text of (node.text ?? "").match(WORD_TOKEN_RE) ?? []) {
        out.push({
          key: `${text}\u0000${marks}`,
          node: { ...node, text },
          hidden: false,
          space: /^\s+$/.test(text),
        });
      }
      continue;
    }
    out.push({ key: `\u0001${nodeKey(node)}`, node, hidden: false, space: false });
  }
  return out;
}

type InlineOp =
  | { kind: "keep"; node: JSONContent }
  | { kind: "del"; node: JSONContent }
  | { kind: "ins"; node: JSONContent };

/**
 * Word diff inside one paragraph. Deletions come before insertions in each
 * changed run, and a lone space between two changes joins the change, so a
 * reworded phrase reads as one struck run and one inserted run.
 */
function diffInline(
  current: readonly JSONContent[],
  target: readonly JSONContent[],
  attrs: InjectAttrs
): JSONContent[] | null {
  const cur = tokens(current, true);
  const tgt = tokens(target, false);
  const visible = cur.filter((t) => !t.hidden);
  if (visible.length * tgt.length > MAX_WORD_GRID) return null;
  const pairs = lcsPairs(
    visible.map((t) => t.key),
    tgt.map((t) => t.key)
  );

  const ops: InlineOp[] = [];
  let vi = 0;
  let tj = 0;
  for (const token of cur) {
    if (token.hidden) {
      ops.push({ kind: "keep", node: token.node });
      continue;
    }
    const match = pairs.get(vi);
    vi += 1;
    if (match === undefined) {
      ops.push({ kind: "del", node: token.node });
      continue;
    }
    for (; tj < match; tj++) ops.push({ kind: "ins", node: tgt[tj]!.node });
    ops.push({ kind: "keep", node: token.node });
    tj = match + 1;
  }
  for (; tj < tgt.length; tj++) ops.push({ kind: "ins", node: tgt[tj]!.node });

  // A single kept space between two changes becomes part of the change.
  for (let i = 1; i < ops.length - 1; i++) {
    const op = ops[i]!;
    if (
      op.kind === "keep" &&
      !isAcceptedDeletion(op.node) &&
      op.node.type === "text" &&
      /^[^\S\n]+$/.test(op.node.text ?? "") &&
      ops[i - 1]!.kind !== "keep" &&
      ops[i + 1]!.kind !== "keep"
    ) {
      ops.splice(i, 1, { kind: "del", node: op.node }, { kind: "ins", node: op.node });
      i += 1;
    }
  }

  // Within each changed run, all deletions first, then all insertions.
  const out: JSONContent[] = [];
  let dels: JSONContent[] = [];
  let ins: JSONContent[] = [];
  const flush = () => {
    out.push(...dels.map((n) => withMark(n, attrs, suggestionDeleteMarkName)));
    out.push(...ins.map((n) => insertedCopy(n, attrs)));
    dels = [];
    ins = [];
  };
  for (const op of ops) {
    if (op.kind === "keep") {
      // Hidden history inside a changed run stays where it is.
      if (isAcceptedDeletion(op.node) && (dels.length || ins.length)) {
        dels.push(op.node);
        continue;
      }
      flush();
      out.push(op.node);
    } else if (op.kind === "del") {
      dels.push(op.node);
    } else {
      ins.push(op.node);
    }
  }
  flush();
  return joinText(out);
}

function liveText(node: JSONContent): string {
  if (isAcceptedDeletion(node)) return "";
  if (node.type === "text") return node.text ?? "";
  return (node.content ?? []).map(liveText).join(" ");
}

function words(node: JSONContent): Set<string> {
  return new Set(liveText(node).toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []);
}

function similarity(a: JSONContent, b: JSONContent): number {
  const wa = words(a);
  const wb = words(b);
  if (wa.size === 0 && wb.size === 0) return 1;
  let shared = 0;
  for (const w of wa) if (wb.has(w)) shared += 1;
  return shared / Math.max(wa.size, wb.size, 1);
}

function canPair(cur: JSONContent, tgt: JSONContent): boolean {
  if (cur.type !== tgt.type) return false;
  if (BLOCK_CONTAINERS.has(cur.type ?? "")) return true;
  if (!INLINE_CONTAINERS.has(cur.type ?? "")) return false;
  // An empty block takes the new text in place rather than lingering.
  if (!liveText(cur).trim()) return true;
  return similarity(cur, tgt) >= MIN_PAIR_SIMILARITY;
}

/** One changed block that kept its identity. */
function diffPaired(cur: JSONContent, tgt: JSONContent, attrs: InjectAttrs): JSONContent[] {
  if (INLINE_CONTAINERS.has(cur.type ?? "")) {
    const content = diffInline(cur.content ?? [], liveView(tgt).content ?? [], attrs);
    if (content) {
      const next: JSONContent = { ...cur, content };
      if (JSON.stringify(cur.attrs ?? {}) !== JSON.stringify(tgt.attrs ?? {})) {
        next.attrs = tgt.attrs;
      }
      return [next];
    }
  } else if (BLOCK_CONTAINERS.has(cur.type ?? "")) {
    const diffed = diffSameShape(cur, tgt, attrs);
    if (diffed) return [diffed];
  }
  return [deletedCopy(cur, attrs), insertedCopy(liveView(tgt), attrs)];
}

/**
 * Diff a table / list / quote child by child, but only when its shape is
 * unchanged (same rows, cells, items). Accept and reject drop fully marked
 * top-level blocks only, so a struck row or item would linger as an empty
 * shell; a shape change is a whole-block strike + insert instead.
 */
function diffSameShape(
  cur: JSONContent,
  tgt: JSONContent,
  attrs: InjectAttrs
): JSONContent | null {
  const curChildren = cur.content ?? [];
  const tgtChildren = tgt.content ?? [];
  if (cur.type !== tgt.type || curChildren.length !== tgtChildren.length) return null;
  const content: JSONContent[] = [];
  for (let i = 0; i < curChildren.length; i++) {
    const c = curChildren[i]!;
    const t = tgtChildren[i]!;
    if (liveKey(c) === liveKey(t)) {
      content.push(c);
    } else if (BLOCK_CONTAINERS.has(c.type ?? "")) {
      const inner = diffSameShape(c, t, attrs);
      if (!inner) return null;
      content.push(inner);
    } else if (c.type === t.type && INLINE_CONTAINERS.has(c.type ?? "")) {
      const inline = diffInline(c.content ?? [], liveView(t).content ?? [], attrs);
      if (!inline) return null;
      content.push({ ...c, content: inline });
    } else {
      return null;
    }
  }
  return { ...cur, content };
}

/**
 * Align blocks by content (LCS on live keys), then inside each changed gap
 * pair blocks that are still recognisably the same block and diff them; the
 * rest are removed (struck) or inserted.
 */
function diffBlocks(
  current: readonly JSONContent[],
  target: readonly JSONContent[],
  attrs: InjectAttrs
): JSONContent[] {
  const curKeys = current.map(liveKey);
  const tgtKeys = target.map(liveKey);
  const pairs = lcsPairs(curKeys, tgtKeys);
  const out: JSONContent[] = [];

  // Pair blocks in order, then emit each run as struck old blocks first and
  // inserted new blocks after, the way Word lays out a replaced passage.
  const emitGap = (curGap: JSONContent[], tgtGap: JSONContent[]) => {
    const pairs: Array<[number, number]> = [];
    let from = 0;
    tgtGap.forEach((tgt, ti) => {
      for (let k = from; k < curGap.length; k++) {
        if (canPair(curGap[k]!, tgt)) {
          pairs.push([k, ti]);
          from = k + 1;
          return;
        }
      }
    });
    let ci = 0;
    let ti = 0;
    for (const [pc, pt] of [...pairs, [curGap.length, tgtGap.length] as [number, number]]) {
      for (; ci < pc; ci++) out.push(deletedCopy(curGap[ci]!, attrs));
      for (; ti < pt; ti++) out.push(insertedCopy(liveView(tgtGap[ti]!), attrs));
      if (pc < curGap.length) out.push(...diffPaired(curGap[pc]!, tgtGap[pt]!, attrs));
      ci = pc + 1;
      ti = pt + 1;
    }
  };

  let c = 0;
  let t = 0;
  const matched = [...pairs.entries()].sort((a, b) => a[0] - b[0]);
  for (const [ci, ti] of matched) {
    emitGap(current.slice(c, ci) as JSONContent[], target.slice(t, ti) as JSONContent[]);
    out.push(current[ci]!);
    c = ci + 1;
    t = ti + 1;
  }
  emitGap(current.slice(c) as JSONContent[], target.slice(t) as JSONContent[]);
  return out;
}

export function buildTrackedDiffDoc(
  current: JSONContent,
  target: JSONContent,
  attrs: InjectAttrs
): JSONContent {
  return {
    ...current,
    content: diffBlocks(current.content ?? [], target.content ?? [], attrs),
  };
}
