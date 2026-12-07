import { describe, expect, it } from "vitest";
import type { JSONContent } from "@tiptap/core";
import { buildTrackedDiffDoc } from "@/lib/suggestions/tracked-diff";
import { liveView } from "@/lib/tiptap/live-view";
import { richJsonToPlainText } from "@/lib/tiptap/rich-text";
import type { InjectAttrs } from "@/lib/suggestions/locator";

const attrs: InjectAttrs = {
  id: "c1",
  authorId: "ai",
  status: "accepted",
  createdAt: "2026-12-07T00:00:00.000Z",
  kind: "fix",
};

function revision(type: "suggestionInsert" | "suggestionDelete", id = "old") {
  return {
    type,
    attrs: { id, authorId: "ai", status: "accepted", createdAt: "", kind: "fix" },
  };
}

const p = (...content: JSONContent[]): JSONContent => ({ type: "paragraph", content });
const t = (text: string, marks?: JSONContent["marks"]): JSONContent =>
  marks ? { type: "text", text, marks } : { type: "text", text };
const doc = (...content: JSONContent[]): JSONContent => ({ type: "doc", content });

function marked(node: JSONContent, type: string, id = "c1"): string {
  let out = "";
  const walk = (n: JSONContent) => {
    if ((n.marks ?? []).some((m) => m.type === type && m.attrs?.id === id)) out += n.text ?? "";
    n.content?.forEach(walk);
  };
  walk(node);
  return out;
}

const live = (d: JSONContent) => richJsonToPlainText(liveView(d)).trim();

describe("buildTrackedDiffDoc", () => {
  it("no change leaves the doc as it was", () => {
    const current = doc(p(t("Alpha beta.")), p(t("Gone", [revision("suggestionDelete")])));
    expect(buildTrackedDiffDoc(current, liveView(current), attrs)).toEqual(current);
  });

  it("marks only the reworded words", () => {
    const current = doc(p(t("The sample was stored at room temperature for two days.")));
    const target = doc(p(t("The sample was stored at 2-8 °C for two days.")));
    const next = buildTrackedDiffDoc(current, target, attrs);
    expect(marked(next, "suggestionDelete")).toBe("room temperature");
    expect(marked(next, "suggestionInsert")).toBe("2-8 °C");
    expect(live(next)).toBe("The sample was stored at 2-8 °C for two days.");
  });

  it("edits a paragraph that already holds struck history without touching it", () => {
    const current = doc(
      p(t("Keep this "), t("old clause ", [revision("suggestionDelete")]), t("and end here."))
    );
    const target = doc(p(t("Keep this and finish here.")));
    const next = buildTrackedDiffDoc(current, target, attrs);
    expect(JSON.stringify(next).split("old clause").length - 1).toBe(1);
    expect(marked(next, "suggestionDelete", "old")).toBe("old clause ");
    expect(marked(next, "suggestionDelete")).toBe("end");
    expect(marked(next, "suggestionInsert")).toBe("finish");
    expect(live(next)).toBe("Keep this and finish here.");
  });

  it("keeps accepted insert history on unchanged words", () => {
    const current = doc(p(t("Added earlier", [revision("suggestionInsert")]), t(" and kept.")));
    const target = doc(p(t("Added earlier and kept. New tail.")));
    const next = buildTrackedDiffDoc(current, target, attrs);
    expect(marked(next, "suggestionInsert", "old")).toBe("Added earlier");
    expect(marked(next, "suggestionInsert")).toBe(" New tail.");
  });

  it("inserts and removes whole blocks in place", () => {
    const current = doc(p(t("First.")), p(t("Second, to remove entirely.")), p(t("Third.")));
    const target = doc(p(t("First.")), p(t("Brand new block.")), p(t("Third.")));
    const next = buildTrackedDiffDoc(current, target, attrs);
    expect(next.content).toHaveLength(4);
    expect(marked(next, "suggestionDelete")).toBe("Second, to remove entirely.");
    expect(marked(next, "suggestionInsert")).toBe("Brand new block.");
    expect(live(next).replace(/\s+/g, " ")).toBe("First. Brand new block. Third.");
  });

  it("diffs inside a table cell, not the whole table", () => {
    const cell = (text: string): JSONContent => ({
      type: "tableCell",
      content: [p(t(text))],
    });
    const table = (a: string, b: string): JSONContent => ({
      type: "table",
      content: [{ type: "tableRow", content: [cell("Limit"), cell(a)] }, { type: "tableRow", content: [cell("Result"), cell(b)] }],
    });
    const next = buildTrackedDiffDoc(doc(table("≤ 5 ppm", "3 ppm")), doc(table("≤ 5 ppm", "4 ppm")), attrs);
    expect(marked(next, "suggestionDelete")).toBe("3");
    expect(marked(next, "suggestionInsert")).toBe("4");
    expect(next.content).toHaveLength(1);
  });

  it("is stable when applied again with the same target", () => {
    const current = doc(p(t("One two three.")));
    const target = doc(p(t("One four three.")));
    const once = buildTrackedDiffDoc(current, target, attrs);
    const twice = buildTrackedDiffDoc(once, target, { ...attrs, id: "c2" });
    expect(twice).toEqual(once);
  });
});
