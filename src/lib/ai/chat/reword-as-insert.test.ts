import { describe, expect, it } from "vitest";
import { isRewordWrittenAsInsert } from "@/lib/ai/chat/reword-as-insert";

const anchor = "This plan describes how we check the device is safe for skin contact.";

describe("isRewordWrittenAsInsert", () => {
  it("flags a rewording sent as an insert after its own sentence (live run, 7 Dec 2026)", () => {
    expect(
      isRewordWrittenAsInsert({
        anchorText: anchor,
        deleteText: "",
        insertText:
          "This document defines the methodology for evaluating the biocompatibility and dermal safety of the device.",
      })
    ).toBe(true);
  });

  it("passes a real replacement, an addition with its space, and a mid-sentence insert", () => {
    expect(
      isRewordWrittenAsInsert({ anchorText: anchor, deleteText: anchor, insertText: "This plan covers skin safety." })
    ).toBe(false);
    expect(
      isRewordWrittenAsInsert({ anchorText: anchor, deleteText: "", insertText: " It also covers the strap." })
    ).toBe(false);
    expect(
      isRewordWrittenAsInsert({ anchorText: "safe for skin", deleteText: "", insertText: " prolonged" })
    ).toBe(false);
    expect(
      isRewordWrittenAsInsert({ anchorText: anchor, deleteText: "", insertText: "\n\n## Scope" })
    ).toBe(false);
  });

  it("leaves an insert that restates its anchor to the locator's restatement guard", () => {
    expect(
      isRewordWrittenAsInsert({ anchorText: anchor, deleteText: "", insertText: `${anchor} It also covers the strap.` })
    ).toBe(false);
  });
});
