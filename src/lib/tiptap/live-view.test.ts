import { describe, expect, it } from "vitest";
import type { JSONContent } from "@tiptap/core";
import { isAcceptedDeletion, liveView } from "@/lib/tiptap/live-view";
import { richJsonToPlainText } from "@/lib/tiptap/rich-text";
import { applyEditToRichDoc, flattenForAnchor } from "@/lib/suggestions/locator";
import { canonicalField } from "@/lib/suggestions/diff-plan";

function del(status: "accepted" | "pending", id = "r1") {
  return {
    type: "suggestionDelete",
    attrs: { id, authorId: "ai", status, createdAt: "", kind: "fix" },
  };
}

const field: JSONContent = {
  type: "doc",
  content: [
    {
      type: "paragraph",
      content: [
        { type: "text", text: "Keep " },
        { type: "text", text: "old words ", marks: [del("accepted")] },
        { type: "text", text: "and this." },
      ],
    },
    {
      type: "paragraph",
      content: [{ type: "text", text: "Gone heading", marks: [del("accepted")] }],
    },
    {
      type: "paragraph",
      content: [{ type: "text", text: "Proposed cut", marks: [del("pending", "p1")] }],
    },
  ],
};

describe("liveView", () => {
  it("drops accepted deletions and keeps block structure", () => {
    const live = liveView(field);
    expect(live.content).toHaveLength(3);
    expect(JSON.stringify(live)).not.toContain("old words");
    expect(live.content?.[1]?.content).toEqual([]);
  });

  it("keeps pending deletions, which are still live", () => {
    expect(JSON.stringify(liveView(field))).toContain("Proposed cut");
    expect(isAcceptedDeletion({ type: "text", text: "x", marks: [del("pending")] })).toBe(false);
  });

  it("returns the same object when nothing is hidden", () => {
    const plain: JSONContent = { type: "doc", content: [{ type: "paragraph" }] };
    expect(liveView(plain)).toBe(plain);
  });

  it("every reader sees the same live text", () => {
    expect(flattenForAnchor(field).text).not.toContain("old words");
    expect(flattenForAnchor(field).text).toContain("Keep and this.");
    expect(richJsonToPlainText(field)).not.toContain("Gone heading");
    expect(canonicalField(field)).not.toContain("old words");
  });

  it("an edit across struck text leaves the struck run untouched", () => {
    const result = applyEditToRichDoc(
      field,
      { anchorText: "Keep and this.", deleteText: "Keep and", insertText: "Retain and" },
      { id: "c1", authorId: "ai", status: "pending", createdAt: "", kind: "fix" }
    );
    expect(result.status).toBe("located");
    const first = result.doc.content?.[0]?.content ?? [];
    const struck = first.find((n) => n.text === "old words ");
    expect(struck?.marks).toEqual([del("accepted")]);
    expect(richJsonToPlainText(liveView(result.doc))).toContain("Retain");
  });
});
