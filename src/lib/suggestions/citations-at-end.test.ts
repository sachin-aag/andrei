import { describe, expect, it } from "vitest";
import type { JSONContent } from "@tiptap/core";
import {
  citationAppendPart,
  documentCitationRule,
  extractCitationBrackets,
  isCitationOnlyText,
  keepEmptyParagraphBeforeCitationHeading,
  moveCitationsToEndOfText,
  normalizeTrailingCitationBlockInDoc,
  normalizeTrailingCitationBlockInText,
  prepareEditForCitationMode,
  sourceCitationBracket,
  sourceCitationForNumber,
  splitEditForCitationsAtEnd,
  stripCitationsFromTableOperation,
  stripCitationsFromText,
  stripTrailingCitationBlockFromDoc,
  stripTrailingCitationBlockFromText,
  stripTrailingCitationsFromContent,
  trailingCitationListStart,
  applyGlobalCitationNumbersToContent,
  citationNumbersFromDoc,
  orderedCitationSourcesFromContent,
} from "./citations-at-end";
import { normalizeSuggestionInsertText } from "@/lib/placeholders/normalize-suggestion-insert";

describe("stripCitationsFromText", () => {
  it("pulls page and filename citations out of mid-sentence inserts", () => {
    expect(
      stripCitationsFromText(" The test met spec [protocol.pdf, p. 3].")
    ).toEqual({
      prose: " The test met spec.",
      citations: ["[protocol.pdf, p. 3]"],
    });
  });

  it("leaves placeholders and ordinary brackets alone", () => {
    expect(stripCitationsFromText("Use [batch number] from the COA.")).toEqual({
      prose: "Use [batch number] from the COA.",
      citations: [],
    });
  });

  it("leaves numeric citation markers in the prose", () => {
    expect(stripCitationsFromText("The test met spec [1].")).toEqual({
      prose: "The test met spec [1].",
      citations: [],
    });
  });

  it("treats a citation-only insert as empty prose", () => {
    expect(stripCitationsFromText("[results.xlsx, p. 1]")).toEqual({
      prose: "",
      citations: ["[results.xlsx, p. 1]"],
    });
    expect(isCitationOnlyText("[results.xlsx, p. 1]\n[protocol.pdf, p. 2]")).toBe(
      true
    );
    expect(isCitationOnlyText("1. [results.xlsx, p. 1]")).toBe(true);
    expect(isCitationOnlyText("[1]")).toBe(false);
  });
});

describe("sourceCitationForNumber", () => {
  it("looks up a parked source from the trailing Citations list", () => {
    const field = [
      "Output met spec [1] for configuration A.",
      "",
      "Citations:",
      "1. [protocol.pdf, p. 3]",
    ].join("\n");
    expect(sourceCitationForNumber(field, 1)).toBe("[protocol.pdf, p. 3]");
    expect(sourceCitationForNumber(field, 2)).toBeNull();
  });
});

describe("moveCitationsToEndOfText", () => {
  it("parks attachment-id cites instead of leaving them inline", () => {
    const markdown = [
      "This test report applies to configurations defined as TOP-00017 and TOP-00051 [me1q4zzhb1me0wwskpmqfw7i].",
      "Tested in accordance with the Perioguide Project Test Plan [swja2t3b3dif1ua8id1zkyz2, p. 1].",
    ].join(" ");
    expect(moveCitationsToEndOfText(markdown)).toBe(
      [
        "This test report applies to configurations defined as TOP-00017 and TOP-00051 [1]. Tested in accordance with the Perioguide Project Test Plan [2].",
        "",
        "Citations:",
        "1. [me1q4zzhb1me0wwskpmqfw7i]",
        "2. [swja2t3b3dif1ua8id1zkyz2, p. 1]",
      ].join("\n")
    );
  });

  it("repairs MJ QMS ids wrapped as placeholders then parks them as citations", () => {
    const drafted =
      "since the last Periodic Re-Qualification [PRQR-25-PR-005: <to be filled>].";
    const normalized = normalizeSuggestionInsertText(drafted);
    expect(moveCitationsToEndOfText(normalized)).toBe(
      [
        "since the last Periodic Re-Qualification [1].",
        "",
        "Citations:",
        "1. [PRQR-25-PR-005]",
      ].join("\n")
    );
  });

  it("repairs mistaken placeholder wrappers then parks attachment-id cites", () => {
    const drafted =
      "defined as TOP-00051 [me1q4zzhb1me0wwskpmqfw7i,: <to be filled>]. " +
      "Tested per the plan [swja2t3b3dif1ua8id1zkyz2,: <to be filled>].";
    const normalized = normalizeSuggestionInsertText(drafted);
    expect(moveCitationsToEndOfText(normalized)).toBe(
      [
        "defined as TOP-00051 [1]. Tested per the plan [2].",
        "",
        "Citations:",
        "1. [me1q4zzhb1me0wwskpmqfw7i]",
        "2. [swja2t3b3dif1ua8id1zkyz2]",
      ].join("\n")
    );
  });

  it("moves a citation out of bold markdown to the end of the word", () => {
    const markdown =
      "Total product scrap or batch loss across all trended themes was **0 [scrap-log.pdf, p. 6]** units. All 4 technical themes remain open.";
    const parked = moveCitationsToEndOfText(markdown);
    expect(parked).toContain("was **0** [1] units.");
    expect(parked).not.toMatch(/\*\*0\s*\[\d+\]/);
    expect(parked).toContain("1. [scrap-log.pdf, p. 6]");
  });

  it("keeps a word-end citation instead of pulling it to the period", () => {
    expect(
      moveCitationsToEndOfText(
        "Total product scrap was **0** [scrap-log.pdf, p. 6] units."
      )
    ).toBe(
      [
        "Total product scrap was **0** [1] units.",
        "",
        "Citations:",
        "1. [scrap-log.pdf, p. 6]",
      ].join("\n")
    );
  });

  it("moves a citation out of the middle of a word", () => {
    expect(
      moveCitationsToEndOfText("zero uni[scrap-log.pdf, p. 6]ts remained.")
    ).toBe(
      [
        "zero units [1] remained.",
        "",
        "Citations:",
        "1. [scrap-log.pdf, p. 6]",
      ].join("\n")
    );
  });

  it("moves inline citations after the prose and any table, leaving numbered markers", () => {
    const markdown = [
      "Power output met the acceptance limit [protocol.pdf, p. 2].",
      "",
      "| Req | P/F |",
      "| --- | --- |",
      "| R-1 | Pass [datasheet.pdf, p. 4] |",
    ].join("\n");
    expect(moveCitationsToEndOfText(markdown)).toBe(
      [
        "Power output met the acceptance limit [1].",
        "",
        "| Req | P/F |",
        "| --- | --- |",
        "| R-1 | Pass [2] |",
        "",
        "Citations:",
        "1. [protocol.pdf, p. 2]",
        "2. [datasheet.pdf, p. 4]",
      ].join("\n")
    );
  });

  it("parks a QMS download-stamped filename as the document number", () => {
    expect(
      moveCitationsToEndOfText(
        "Media fill MF-24-001 was executed [PQR-24-PR-102_20250320092518.pdf, p. 1]."
      )
    ).toBe(
      [
        "Media fill MF-24-001 was executed [1].",
        "",
        "Citations:",
        "1. [PQR-24-PR-102.pdf, p. 1]",
      ].join("\n")
    );
  });

  it("numbers underscored Convergent document-number cites instead of leaving them inline", () => {
    const markdown = [
      "All testing was performed between 15 June 2023 and 19 July 2023 [790-00134R_Rev_U_Solea_Model_3_Software_Design_Verification_Test_Report_(Report_Only).docx, p. 1].",
      "",
      "The datasheets were signed by their supervisor, Jai Paul [790-00134R_Rev_U_Solea_Model_3_Software_Design_Verification_Test_Report_(Report_Only).docx, p. 1].",
      "",
      "All testing was performed between 16 FEB 2024 and 20 FEB 2024 [790-00134R_Rev_U_Solea_Model_3_Software_Design_Verification_Test_Report_(Report_Only).docx, p. 4].",
    ].join("\n");
    expect(moveCitationsToEndOfText(markdown)).toBe(
      [
        "All testing was performed between 15 June 2023 and 19 July 2023 [1].",
        "",
        "The datasheets were signed by their supervisor, Jai Paul [1].",
        "",
        "All testing was performed between 16 FEB 2024 and 20 FEB 2024 [2].",
        "",
        "Citations:",
        "1. [790-00134R_Rev_U_Solea_Model_3_Software_Design_Verification_Test_Report_(Report_Only).docx, p. 1]",
        "2. [790-00134R_Rev_U_Solea_Model_3_Software_Design_Verification_Test_Report_(Report_Only).docx, p. 4]",
      ].join("\n")
    );
  });

  it("reuses an existing list number instead of duplicating the source", () => {
    const markdown = [
      "Outcome is Pass [protocol.pdf, p. 2].",
      "",
      "Citations:",
      "[protocol.pdf, p. 2]",
    ].join("\n");
    expect(moveCitationsToEndOfText(markdown)).toBe(
      [
        "Outcome is Pass [1].",
        "",
        "Citations:",
        "1. [protocol.pdf, p. 2]",
      ].join("\n")
    );
  });

  it("rewrites a bare trailing cite list under a numbered Citations heading", () => {
    const markdown = [
      "Outcome is Pass [protocol.pdf, p. 2].",
      "",
      "[protocol.pdf, p. 2]",
    ].join("\n");
    expect(moveCitationsToEndOfText(markdown)).toBe(
      [
        "Outcome is Pass [1].",
        "",
        "Citations:",
        "1. [protocol.pdf, p. 2]",
      ].join("\n")
    );
  });

  it("emits a combined marker for multiple sources on one claim", () => {
    expect(
      moveCitationsToEndOfText(
        "Met spec [protocol.pdf, p. 2] [datasheet.pdf, p. 4]."
      )
    ).toBe(
      [
        "Met spec [1,2].",
        "",
        "Citations:",
        "1. [protocol.pdf, p. 2]",
        "2. [datasheet.pdf, p. 4]",
      ].join("\n")
    );
  });
});

describe("splitEditForCitationsAtEnd", () => {
  it("splits a body insert plus citation into a marker and a numbered list", () => {
    expect(
      splitEditForCitationsAtEnd({
        anchorText: "output power was acceptable",
        deleteText: "",
        insertText: " at 9.8 W [protocol.pdf, p. 3]",
      })
    ).toEqual({
      anchorText: "output power was acceptable",
      deleteText: "",
      insertText: " at 9.8 W [1]",
      second: {
        anchorText: "",
        deleteText: "",
        insertText: "Citations:\n1. [protocol.pdf, p. 3]",
      },
    });
  });

  it("keeps a scoped cell edit marker and appends the numbered citation", () => {
    const split = splitEditForCitationsAtEnd({
      anchorText: "",
      deleteText: "Pass",
      insertText: "Pass — see protocol [protocol.pdf, p. 1]",
      scope: { kind: "cell", row: 2, col: 3 },
    });
    expect(split.scope).toEqual({ kind: "cell", row: 2, col: 3 });
    expect(split.insertText).toBe("Pass — see protocol [1]");
    expect(split.second).toEqual({
      anchorText: "",
      deleteText: "",
      insertText: "Citations:\n1. [protocol.pdf, p. 1]",
    });
  });

  it("keeps a citation-only insert as a marker at the claim", () => {
    expect(
      splitEditForCitationsAtEnd({
        anchorText: "the requirement is met",
        deleteText: "",
        insertText: " [protocol.pdf, p. 2]",
      })
    ).toEqual({
      anchorText: "the requirement is met",
      deleteText: "",
      insertText: " [1]",
      second: {
        anchorText: "",
        deleteText: "",
        insertText: "Citations:\n1. [protocol.pdf, p. 2]",
      },
    });
  });

  it("reuses the next number when the field already has a Citations list", () => {
    expect(
      splitEditForCitationsAtEnd(
        {
          anchorText: "the requirement is met",
          deleteText: "",
          insertText: " for configuration B [datasheet.pdf, p. 4]",
        },
        {
          existingFieldText: [
            "Existing note",
            "",
            "Citations:",
            "[protocol.pdf, p. 2]",
          ].join("\n"),
        }
      )
    ).toEqual({
      anchorText: "the requirement is met",
      deleteText: "",
      insertText: " for configuration B [2]",
      second: {
        anchorText: "",
        deleteText: "",
        insertText: "2. [datasheet.pdf, p. 4]",
      },
    });
  });

  it("attaches markers when the model still uses a split second part", () => {
    expect(
      splitEditForCitationsAtEnd({
        anchorText: "output power was acceptable",
        deleteText: "",
        insertText: " at 9.8 W",
        second: {
          anchorText: "",
          deleteText: "",
          insertText: "Citations:\n[protocol.pdf, p. 3]",
        },
      })
    ).toEqual({
      anchorText: "output power was acceptable",
      deleteText: "",
      insertText: " at 9.8 W [1]",
      second: {
        anchorText: "",
        deleteText: "",
        insertText: "Citations:\n1. [protocol.pdf, p. 3]",
      },
    });
  });

  it("reuses an existing list number at a new claim without appending again", () => {
    expect(
      splitEditForCitationsAtEnd(
        {
          anchorText: "the requirement is met",
          deleteText: "",
          insertText: " for configuration A [protocol.pdf, p. 2]",
        },
        {
          existingFieldText: [
            "Existing note",
            "",
            "Citations:",
            "1. [protocol.pdf, p. 2]",
          ].join("\n"),
        }
      )
    ).toEqual({
      anchorText: "the requirement is met",
      deleteText: "",
      insertText: " for configuration A [1]",
    });
  });
});

describe("prepareEditForCitationMode", () => {
  const split = {
    anchorText: "met spec",
    deleteText: "",
    insertText: " at 9.8 W [protocol.pdf, p. 3]",
    second: {
      anchorText: "",
      deleteText: "",
      insertText: "[protocol.pdf, p. 3]",
    },
  };

  it("drops a second part when the mode is off", () => {
    expect(
      prepareEditForCitationMode(split, { citationsAtEndOfSection: false })
    ).toEqual({
      anchorText: "met spec",
      deleteText: "",
      insertText: " at 9.8 W [protocol.pdf, p. 3]",
    });
  });

  it("splits when the mode is on", () => {
    expect(
      prepareEditForCitationMode(
        {
          anchorText: "met spec",
          deleteText: "",
          insertText: " at 9.8 W [protocol.pdf, p. 3]",
        },
        { citationsAtEndOfSection: true }
      )
    ).toEqual({
      anchorText: "met spec",
      deleteText: "",
      insertText: " at 9.8 W [1]",
      second: {
        anchorText: "",
        deleteText: "",
        insertText: "Citations:\n1. [protocol.pdf, p. 3]",
      },
    });
  });
});

describe("documentCitationRule", () => {
  it("asks for inline cites when the mode is off and end-of-section when on", () => {
    expect(documentCitationRule(false)).toContain("in prose");
    expect(documentCitationRule(false)).not.toContain("end of the section");
    expect(documentCitationRule(true)).toContain("end of the section field");
    expect(documentCitationRule(true)).toContain("Citations:");
    expect(documentCitationRule(true)).toContain("supported word or claim");
    expect(documentCitationRule(true)).toContain("[1,2]");
    expect(documentCitationRule(false)).toContain("missing or ambiguous");
    expect(documentCitationRule(true)).toContain("missing or ambiguous");
    expect(documentCitationRule(false)).toMatch(/absolute PDF page/i);
    expect(documentCitationRule(true)).toMatch(/absolute PDF page/i);
  });
});

describe("sourceCitationBracket", () => {
  it("includes p. N when the page is a known integer", () => {
    expect(sourceCitationBracket("Mechanical Test Report.pdf", 119)).toBe(
      "[Mechanical Test Report.pdf, p. 119]"
    );
  });

  it("omits the page when it is missing or invalid", () => {
    expect(sourceCitationBracket("Mechanical Test Report.pdf")).toBe(
      "[Mechanical Test Report.pdf]"
    );
    expect(sourceCitationBracket("Mechanical Test Report.pdf", null)).toBe(
      "[Mechanical Test Report.pdf]"
    );
    expect(sourceCitationBracket("Mechanical Test Report.pdf", 0)).toBe(
      "[Mechanical Test Report.pdf]"
    );
  });

  it("strips a QMS download stamp from the filename", () => {
    expect(
      sourceCitationBracket("PQR-24-PR-102_20250320092518.pdf", 1)
    ).toBe("[PQR-24-PR-102.pdf, p. 1]");
  });
});

describe("stripCitationsFromTableOperation", () => {
  it("puts numbered markers in edited cells and returns an append part", () => {
    const { operation, citations } = stripCitationsFromTableOperation({
      kind: "edit_cells",
      tableIndex: 0,
      cells: [
        {
          row: 1,
          col: 2,
          expectedText: "Pass",
          insertText: "Pass [protocol.pdf, p. 3]",
        },
      ],
    });
    expect(citations).toEqual(["[protocol.pdf, p. 3]"]);
    expect(operation.kind).toBe("edit_cells");
    if (operation.kind !== "edit_cells") return;
    expect(operation.cells[0]?.insertText).toBe("Pass [1]");
    expect(citationAppendPart(citations, "Existing prose")).toEqual({
      anchorText: "",
      deleteText: "",
      insertText: "Citations:\n1. [protocol.pdf, p. 3]",
    });
    expect(
      citationAppendPart(
        citations,
        ["Existing prose", "", "Citations:", "[other.pdf, p. 1]"].join("\n")
      )
    ).toEqual({
      anchorText: "",
      deleteText: "",
      insertText: "2. [protocol.pdf, p. 3]",
    });
    expect(
      citationAppendPart(
        citations,
        ["Already listed", "", "Citations:", "[protocol.pdf, p. 3]"].join("\n")
      )
    ).toBeUndefined();
  });

  it("strips source cites from a new table's headers and rows", () => {
    const { operation, citations } = stripCitationsFromTableOperation({
      kind: "create_table",
      headers: ["Req", "Result"],
      rows: [["SW-1 [protocol.pdf, p. 3]", "Pass"]],
    });
    expect(citations).toEqual(["[protocol.pdf, p. 3]"]);
    expect(operation.kind).toBe("create_table");
    if (operation.kind !== "create_table") return;
    expect(operation.rows?.[0]?.[0]).toBe("SW-1 [1]");
  });

  it("leaves delete_table operations unchanged", () => {
    const { operation, citations } = stripCitationsFromTableOperation({
      kind: "delete_table",
      tableIndex: 0,
    });
    expect(citations).toEqual([]);
    expect(operation).toEqual({ kind: "delete_table", tableIndex: 0 });
  });

  it("assigns unique numbers to multiple sources in a single edit", () => {
    // Multiple cells with different sources should each get unique citation numbers
    const { operation, citations } = stripCitationsFromTableOperation({
      kind: "edit_cells",
      tableIndex: 0,
      cells: [
        { row: 0, col: 0, expectedText: "", insertText: "Value A [doc1.pdf, p. 1]" },
        { row: 1, col: 0, expectedText: "", insertText: "Value B [doc2.pdf, p. 5]" },
        { row: 2, col: 0, expectedText: "", insertText: "Value C [doc3.pdf, p. 10]" },
      ],
    });
    expect(citations).toEqual([
      "[doc1.pdf, p. 1]",
      "[doc2.pdf, p. 5]",
      "[doc3.pdf, p. 10]",
    ]);
    expect(operation.kind).toBe("edit_cells");
    if (operation.kind !== "edit_cells") return;
    expect(operation.cells[0]?.insertText).toBe("Value A [1]");
    expect(operation.cells[1]?.insertText).toBe("Value B [2]");
    expect(operation.cells[2]?.insertText).toBe("Value C [3]");
  });

  it("reuses the same number when the same source appears in multiple cells", () => {
    // Same source in multiple cells should use the same citation number
    const { operation, citations } = stripCitationsFromTableOperation({
      kind: "edit_cells",
      tableIndex: 0,
      cells: [
        { row: 0, col: 0, expectedText: "", insertText: "First [doc.pdf, p. 1]" },
        { row: 1, col: 0, expectedText: "", insertText: "Second [doc.pdf, p. 1]" },
        { row: 2, col: 0, expectedText: "", insertText: "Third [other.pdf, p. 2]" },
      ],
    });
    // Only 2 unique sources
    expect(citations).toEqual(["[doc.pdf, p. 1]", "[other.pdf, p. 2]"]);
    expect(operation.kind).toBe("edit_cells");
    if (operation.kind !== "edit_cells") return;
    expect(operation.cells[0]?.insertText).toBe("First [1]");
    expect(operation.cells[1]?.insertText).toBe("Second [1]");
    expect(operation.cells[2]?.insertText).toBe("Third [2]");
  });

  it("continues numbering from existing citations in the field", () => {
    // When the field already has [1] and [2], new citations should start at [3]
    const existingFieldText = [
      "Some prose [1].",
      "",
      "Citations:",
      "1. [existing1.pdf, p. 1]",
      "2. [existing2.pdf, p. 2]",
    ].join("\n");
    const { operation, citations } = stripCitationsFromTableOperation(
      {
        kind: "edit_cells",
        tableIndex: 0,
        cells: [
          { row: 0, col: 0, expectedText: "", insertText: "New [new.pdf, p. 3]" },
        ],
      },
      existingFieldText
    );
    expect(citations).toEqual(["[new.pdf, p. 3]"]);
    expect(operation.kind).toBe("edit_cells");
    if (operation.kind !== "edit_cells") return;
    // Should get [3] since [1] and [2] are already used
    expect(operation.cells[0]?.insertText).toBe("New [3]");
    // citationAppendPart should create "3. [new.pdf, p. 3]"
    expect(citationAppendPart(citations, existingFieldText)).toEqual({
      anchorText: "",
      deleteText: "",
      insertText: "3. [new.pdf, p. 3]",
    });
  });

  it("does not double-assign numbers when sources repeat across cells and rows", () => {
    // Complex scenario: multiple cells, some with same source, some different
    // Should produce consistent numbering
    const { operation, citations } = stripCitationsFromTableOperation({
      kind: "insert_rows",
      tableIndex: 0,
      afterRow: 0,
      rows: [
        ["Item 1 [A.pdf, p. 1]", "Result [B.pdf, p. 2]", "Notes [A.pdf, p. 1]"],
        ["Item 2 [B.pdf, p. 2]", "Result [C.pdf, p. 3]", "Notes [A.pdf, p. 1]"],
      ],
    });
    // Only 3 unique sources, in order of first appearance
    expect(citations).toEqual(["[A.pdf, p. 1]", "[B.pdf, p. 2]", "[C.pdf, p. 3]"]);
    expect(operation.kind).toBe("insert_rows");
    if (operation.kind !== "insert_rows") return;
    expect(operation.rows[0]).toEqual(["Item 1 [1]", "Result [2]", "Notes [1]"]);
    expect(operation.rows[1]).toEqual(["Item 2 [2]", "Result [3]", "Notes [1]"]);
  });

  it("handles insert_rows with multi-source citations", () => {
    const { operation, citations } = stripCitationsFromTableOperation({
      kind: "insert_rows",
      tableIndex: 0,
      afterRow: 1,
      rows: [
        ["Item A [doc1.pdf, p. 1]", "Pass [doc2.pdf, p. 2]"],
        ["Item B [doc1.pdf, p. 1]", "Fail [doc3.pdf, p. 3]"],
      ],
    });
    expect(citations).toEqual([
      "[doc1.pdf, p. 1]",
      "[doc2.pdf, p. 2]",
      "[doc3.pdf, p. 3]",
    ]);
    expect(operation.kind).toBe("insert_rows");
    if (operation.kind !== "insert_rows") return;
    expect(operation.rows[0]).toEqual(["Item A [1]", "Pass [2]"]);
    expect(operation.rows[1]).toEqual(["Item B [1]", "Fail [3]"]);
  });
});

describe("keepEmptyParagraphBeforeCitationHeading", () => {
  it("keeps only an empty spacer immediately before Citations:", () => {
    expect(
      keepEmptyParagraphBeforeCitationHeading(
        { type: "paragraph" },
        {
          type: "paragraph",
          content: [{ type: "text", text: "Citations:" }],
        }
      )
    ).toBe(true);
    expect(
      keepEmptyParagraphBeforeCitationHeading(
        { type: "paragraph" },
        {
          type: "paragraph",
          content: [{ type: "text", text: "Body copy." }],
        }
      )
    ).toBe(false);
  });
});

describe("extractCitationBrackets", () => {
  it("dedupes repeated source cites and ignores numeric markers", () => {
    expect(
      extractCitationBrackets("[a.pdf, p. 1] and again [a.pdf, p. 1] [1]")
    ).toEqual(["[a.pdf, p. 1]"]);
  });
});

describe("normalizeTrailingCitationBlockInText", () => {
  it("numbers a legacy unnumbered list without inventing body markers", () => {
    expect(
      normalizeTrailingCitationBlockInText(
        "Verify REQ-101.\n\nCitations:\n[protocol.pdf, p. 3]"
      )
    ).toBe("Verify REQ-101.\n\nCitations:\n1. [protocol.pdf, p. 3]");
  });

  it("strips a download stamp from an already parked source", () => {
    expect(
      normalizeTrailingCitationBlockInText(
        "Media fill executed [1].\n\nCitations:\n1. [PQR-24-PR-102_20250320092518.pdf, p. 1]"
      )
    ).toBe(
      "Media fill executed [1].\n\nCitations:\n1. [PQR-24-PR-102.pdf, p. 1]"
    );
  });
});

describe("stripTrailingCitationBlockFromText", () => {
  it("drops a trailing Citations: list, numbered markers, and keeps the body", () => {
    expect(
      stripTrailingCitationBlockFromText(
        "Verify REQ-101 [1].\n\nCitations:\n1. [protocol.pdf, p. 3]\n2. [results.xlsx, p. 1]"
      )
    ).toBe("Verify REQ-101.");
  });

  it("leaves body-only text unchanged", () => {
    expect(stripTrailingCitationBlockFromText("Verify REQ-101.")).toBe(
      "Verify REQ-101."
    );
  });

  it("does not strip numeric brackets that are not in the citation list", () => {
    expect(
      stripTrailingCitationBlockFromText(
        "See SOP [12] and the result [1].\n\nCitations:\n1. [protocol.pdf, p. 3]"
      )
    ).toBe("See SOP [12] and the result.");
  });
});

describe("trailingCitationListStart", () => {
  it("points at the bibliography while leaving body [n] markers in the prefix", () => {
    const text =
      "Effective date 06-11-2025 [1].\n\nCitations:\n1. [Design Qualification.PDF, p. 1]";
    const start = trailingCitationListStart(text);
    expect(start).toBeGreaterThan(0);
    expect(text.slice(0, start)).toContain("[1]");
    expect(text.slice(start)).toContain("Citations:");
  });

  it("returns -1 when the field has no Citations list", () => {
    expect(trailingCitationListStart("Effective date 06-11-2025.")).toBe(-1);
  });
});

describe("stripTrailingCitationBlockFromDoc", () => {
  function paragraph(text?: string): JSONContent {
    return text
      ? { type: "paragraph", content: [{ type: "text", text }] }
      : { type: "paragraph" };
  }

  it("drops the spacer, heading, and citation lines after a table", () => {
    const table: JSONContent = {
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [
            {
              type: "tableCell",
              content: [paragraph("REQ-101")],
            },
          ],
        },
      ],
    };
    const stripped = stripTrailingCitationBlockFromDoc({
      type: "doc",
      content: [
        table,
        paragraph(),
        paragraph("Citations:"),
        paragraph("[protocol.pdf, p. 3]"),
      ],
    });
    expect(stripped.content).toEqual([table]);
  });

  it("strips matching numbered markers from table cells", () => {
    const stripped = stripTrailingCitationBlockFromDoc({
      type: "doc",
      content: [
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                {
                  type: "tableCell",
                  content: [paragraph("Pass [1]")],
                },
              ],
            },
          ],
        },
        paragraph(),
        paragraph("Citations:"),
        paragraph("1. [protocol.pdf, p. 3]"),
      ],
    });
    expect(stripped.content).toEqual([
      {
        type: "table",
        content: [
          {
            type: "tableRow",
            content: [
              {
                type: "tableCell",
                content: [paragraph("Pass")],
              },
            ],
          },
        ],
      },
    ]);
  });

  it("keeps a table that was appended after Citations when stripping the list", () => {
    const table: JSONContent = {
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [
            {
              type: "tableCell",
              content: [paragraph("REQ-101")],
            },
          ],
        },
      ],
    };
    const stripped = stripTrailingCitationBlockFromDoc({
      type: "doc",
      content: [
        paragraph("Body."),
        paragraph("Citations:"),
        paragraph("1. [protocol.pdf, p. 3]"),
        table,
      ],
    });
    expect(stripped.content?.map((n) => n.type)).toEqual(["paragraph", "table"]);
  });

  it("does not strip inline body text that is not a trailing block", () => {
    const doc: JSONContent = {
      type: "doc",
      content: [paragraph("The output met spec [protocol.pdf, p. 3].")],
    };
    expect(stripTrailingCitationBlockFromDoc(doc)).toEqual(doc);
  });
});

describe("stripTrailingCitationsFromContent", () => {
  it("strips each TipTap field in a section object", () => {
    const result = stripTrailingCitationsFromContent({
      narrative: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "Verify REQ-101 [1]." }],
          },
          { type: "paragraph" },
          {
            type: "paragraph",
            content: [{ type: "text", text: "Citations:" }],
          },
          {
            type: "paragraph",
            content: [{ type: "text", text: "1. [protocol.pdf, p. 3]" }],
          },
        ],
      },
      table: { type: "doc", content: [{ type: "paragraph" }] },
    }) as { narrative: JSONContent; table: JSONContent };

    expect(result.narrative.content).toEqual([
      {
        type: "paragraph",
        content: [{ type: "text", text: "Verify REQ-101." }],
      },
    ]);
    expect(result.table).toEqual({
      type: "doc",
      content: [{ type: "paragraph" }],
    });
  });
});

describe("applyGlobalCitationNumbersToContent", () => {
  it("drops the list and rewrites local markers using the global map", () => {
    const next = applyGlobalCitationNumbersToContent(
      {
        narrative: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: "IQ completed [1]." }],
            },
            { type: "paragraph" },
            {
              type: "paragraph",
              content: [{ type: "text", text: "Citations:" }],
            },
            {
              type: "paragraph",
              content: [{ type: "text", text: "1. [iq.pdf, p. 4]" }],
            },
          ],
        },
      },
      new Map([["[iq.pdf, p. 4]", 7]])
    ) as { narrative: JSONContent };

    expect(
      next.narrative.content
        ?.map((node) =>
          (node.content ?? [])
            .map((child) => (child as { text?: string }).text ?? "")
            .join("")
        )
        .join("\n")
    ).toBe("IQ completed [7].");
  });
});

describe("citationNumbersFromDoc", () => {
  it("falls back to body markers when the trailing list was already dropped", () => {
    const doc: JSONContent = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "The URS was approved [1] and [2]." }],
        },
      ],
    };
    expect([...citationNumbersFromDoc(doc)].toSorted((a, b) => a - b)).toEqual([
      1, 2,
    ]);
  });
});

describe("orderedCitationSourcesFromContent", () => {
  it("walks nested fields in first-appearance order", () => {
    expect(
      orderedCitationSourcesFromContent({
        narrative:
          "Approved [1].\n\nCitations:\n1. [urs.pdf, p. 2]",
        table: "IQ [1]\n\nCitations:\n1. [iq.pdf, p. 4]",
      })
    ).toEqual(["[urs.pdf, p. 2]", "[iq.pdf, p. 4]"]);
  });
});

describe("normalizeTrailingCitationBlockInDoc", () => {
  function paragraph(text?: string): JSONContent {
    return text
      ? { type: "paragraph", content: [{ type: "text", text }] }
      : { type: "paragraph" };
  }

  it("moves a table that landed below Citations back above the list", () => {
    const table: JSONContent = {
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [
            {
              type: "tableCell",
              content: [paragraph("SW version")],
            },
          ],
        },
      ],
    };
    const next = normalizeTrailingCitationBlockInDoc({
      type: "doc",
      content: [
        paragraph("This report covers Solea Model 3."),
        paragraph("Citations:"),
        paragraph("1. [790-00134R_Rev_U.docx, p. 1]"),
        table,
      ],
    });
    const types = next.content?.map((n) => n.type) ?? [];
    const citeAt = next.content?.findIndex(
      (n) => n.content?.[0] && "text" in n.content[0] && n.content[0].text === "Citations:"
    );
    expect(citeAt).toBeGreaterThan(0);
    expect(types[citeAt! - 1] === "table" || types.slice(0, citeAt).includes("table")).toBe(
      true
    );
    expect(types.slice(citeAt).includes("table")).toBe(false);
    expect(types.at(-1)).toBe("paragraph");
  });
});
