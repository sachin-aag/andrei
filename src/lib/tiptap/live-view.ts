import type { JSONContent } from "@tiptap/core";

/**
 * A tracked field holds live text plus revision history. Accepted deletions
 * are history: they stay in the stored doc so Word export can write `w:del`,
 * but nothing that reads the field's meaning (merge planner, anchor index,
 * prompts) may treat them as text. Pending marks are not history: a pending
 * delete is still live until someone accepts it.
 */
export function isAcceptedDeletion(node: JSONContent): boolean {
  return (node.marks ?? []).some(
    (mark) =>
      mark.type === "suggestionDelete" &&
      (mark.attrs as { status?: string } | undefined)?.status === "accepted"
  );
}

function hasAcceptedDeletion(node: JSONContent): boolean {
  if (isAcceptedDeletion(node)) return true;
  return (node.content ?? []).some(hasAcceptedDeletion);
}

/**
 * The doc a reader sees: inline nodes carrying an accepted deletion are
 * dropped. Block structure is kept (a fully deleted paragraph stays as an
 * empty paragraph), so block positions line up with the stored doc.
 * Returns the input unchanged when there is nothing to hide.
 */
export function liveView(doc: JSONContent): JSONContent {
  if (!hasAcceptedDeletion(doc)) return doc;
  const visit = (node: JSONContent): JSONContent => {
    if (!node.content) return node;
    const content = node.content
      .filter((child) => !isAcceptedDeletion(child))
      .map(visit);
    return { ...node, content };
  };
  return visit(doc);
}
