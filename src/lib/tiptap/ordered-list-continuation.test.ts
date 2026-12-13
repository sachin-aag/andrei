import { describe, expect, it } from "vitest";
import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { continuedOrderedListStarts } from "./ordered-list-continuation";

const schema = getSchema([StarterKit]);
const p = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
const ol = (...items: string[]) => ({
  type: "orderedList",
  content: items.map((t) => ({ type: "listItem", content: [p(t)] })),
});
const ul = (...items: string[]) => ({
  type: "bulletList",
  content: items.map((t) => ({ type: "listItem", content: [p(t)] })),
});
const starts = (content: unknown[]) =>
  continuedOrderedListStarts(schema.nodeFromJSON({ type: "doc", content })).map(
    (s) => s.start
  );

describe("continuedOrderedListStarts", () => {
  it("numbers steps split by paragraphs and bullets 1, 2, 3 like Word export", () => {
    expect(
      starts([
        ol("Process reviewed"),
        p("The recipe was verified:"),
        ul("Condenser", "Alarms"),
        ol("Chronological review"),
        p("During monitoring:"),
        ol("Systems review", "Historical review"),
      ])
    ).toEqual([2, 3]);
  });

  it("restarts after a heading", () => {
    expect(
      starts([
        ol("One", "Two"),
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Next" }] },
        ol("One again"),
      ])
    ).toEqual([]);
  });
});
