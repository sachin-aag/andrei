import { Extension } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { breaksOrderedListSequence } from "@/lib/tiptap/list-style";

/**
 * A field written as "1. Step / paragraph / - bullets / 2. Step" stores one
 * orderedList per step, and each one renders from 1. Word export already
 * continues a field's top-level numbered lists until a heading or table
 * (`narrative-to-docx-xml.ts`); this paints the same numbers in the editor
 * with a `start` attribute, without touching the stored doc.
 */

/** Start number for each top-level orderedList that continues an earlier one. */
export function continuedOrderedListStarts(
  doc: PMNode
): Array<{ pos: number; size: number; start: number }> {
  const out: Array<{ pos: number; size: number; start: number }> = [];
  let count = 0;
  doc.forEach((node, offset) => {
    if (breaksOrderedListSequence(node.type.name)) {
      count = 0;
      return;
    }
    if (node.type.name !== "orderedList") return;
    const own = Number(node.attrs.start ?? 1);
    if (count > 0 && own === 1) {
      out.push({ pos: offset, size: node.nodeSize, start: count + 1 });
      count += node.childCount;
      return;
    }
    count = (own > 1 ? own - 1 : 0) + node.childCount;
  });
  return out;
}

function decorations(doc: PMNode): DecorationSet {
  const starts = continuedOrderedListStarts(doc);
  if (starts.length === 0) return DecorationSet.empty;
  return DecorationSet.create(
    doc,
    starts.map(({ pos, size, start }) =>
      Decoration.node(pos, pos + size, { start: String(start) })
    )
  );
}

const key = new PluginKey<DecorationSet>("orderedListContinuation");

export const OrderedListContinuation = Extension.create({
  name: "orderedListContinuation",
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: (_, state) => decorations(state.doc),
          apply: (tr, old) => (tr.docChanged ? decorations(tr.doc) : old),
        },
        props: {
          decorations: (state) => key.getState(state),
        },
      }),
    ];
  },
});
