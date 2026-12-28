import { describe, expect, it } from "vitest";
import {
  draftTextFromCommentContent,
  extractDraftsFromChatParts,
  isEditedAfterApply,
  isHeavyEdit,
  sampleById,
} from "./drafts";

describe("extractDraftsFromChatParts", () => {
  it("reads proposed and drafted tool outputs and skips lookups", () => {
    const drafts = extractDraftsFromChatParts([
      {
        type: "tool-search_documents",
        state: "output-available",
        output: { hits: [] },
      },
      {
        type: "tool-edit_table",
        state: "output-available",
        output: {
          status: "proposed",
          suggestionId: "sug-table",
          section: "elr_qualification",
          targetField: "table",
          summary: "PQ row",
        },
      },
      {
        type: "tool-draft_field",
        state: "output-available",
        output: {
          status: "drafted",
          suggestionId: "sug-prose",
          section: "elr_calibration",
          targetField: "narrative",
          summary: "assessment",
        },
      },
      {
        type: "tool-edit_table",
        state: "output-available",
        output: { status: "invalid", hint: "no" },
      },
    ]);
    expect(drafts.map((row) => row.suggestionId)).toEqual([
      "sug-table",
      "sug-prose",
    ]);
    expect(drafts[0]?.kind).toBe("table");
    expect(drafts[1]?.kind).toBe("narrative");
  });

  it("skips a turn with no drafts", () => {
    expect(
      extractDraftsFromChatParts([
        { type: "text", text: "here is what I found" },
        {
          type: "tool-read_section",
          state: "output-available",
          output: { ok: true },
        },
      ])
    ).toEqual([]);
  });
});

describe("draftTextFromCommentContent", () => {
  it("joins insert text and table cell writes", () => {
    const content = JSON.stringify({
      insertText: "PQ completed.",
      tableOperation: {
        kind: "edit_cells",
        tableIndex: 0,
        cells: [{ row: 1, col: 4, insertText: "29/06/24" }],
      },
    });
    expect(draftTextFromCommentContent(content)).toContain("PQ completed.");
    expect(draftTextFromCommentContent(content)).toContain("29/06/24");
  });
});

describe("isHeavyEdit", () => {
  it("is true when the live field no longer contains the draft", () => {
    expect(
      isHeavyEdit(
        "Date Completed 29/06/24",
        "Date Completed 28/06/2024 after vacuum test"
      )
    ).toBe(true);
  });

  it("is false when the draft is still in the field", () => {
    expect(
      isHeavyEdit("Date Completed 29/06/24", "PQ row Date Completed 29/06/24 NA")
    ).toBe(false);
  });
});

describe("isEditedAfterApply", () => {
  it("is true when the user appends after apply", () => {
    expect(
      isEditedAfterApply(
        "The batch failed in-process control.",
        "The batch failed in-process control. Reviewed on 12 Dec."
      )
    ).toBe(true);
  });

  it("is true when middle words change", () => {
    expect(
      isEditedAfterApply(
        "The batch failed in-process control.",
        "The batch failed finished-goods inspection."
      )
    ).toBe(true);
  });

  it("is false when the live field still matches the applied baseline", () => {
    expect(
      isEditedAfterApply(
        "The batch failed in-process control.",
        "The batch  failed   in-process control."
      )
    ).toBe(false);
  });
});

describe("sampleById", () => {
  it("is stable for a given id and rate", () => {
    const a = sampleById("sug-stable", 0.5);
    const b = sampleById("sug-stable", 0.5);
    expect(a).toBe(b);
  });

  it("captures nothing at rate 0 and everything at rate 1", () => {
    expect(sampleById("x", 0)).toBe(false);
    expect(sampleById("x", 1)).toBe(true);
  });
});
