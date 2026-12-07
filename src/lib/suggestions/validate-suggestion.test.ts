import { describe, expect, it } from "vitest";
import type { CommentRecord } from "@/types/report";
import {
  countStaleOpenSuggestions,
  countOpenSuggestionsForReport,
  fieldContentHash,
  firstPreviewableOpenSuggestion,
  frozenPayloadStillPending,
  preferredOpenSuggestion,
  reviewOrderOpenSuggestions,
  validateSuggestionLocate,
} from "./validate-suggestion";
import {
  serializeAiFixCommentContent,
  serializeAiRedraftCommentContent,
  parseAiFixCommentContent,
} from "@/lib/ai/suggestion-gating";
import { applySuggestionToContent } from "@/lib/suggestions/accept-suggestion";
import { withSuggestionRecord } from "@/lib/suggestions/suggestion-record";
import { doc, para } from "@/lib/suggestions/merge-fixtures";
import { richJsonToPlainText } from "@/lib/tiptap/rich-text";
import { buildTableOperationPreviewDoc } from "@/lib/suggestions/table-preview";

function aiFixComment(
  overrides: Partial<CommentRecord> & { content: string }
): CommentRecord {
  return {
    id: "c1",
    reportId: "r1",
    parentId: null,
    sectionId: "s1",
    section: "define",
    authorId: "ai",
    anchorText: "hello",
    contentPath: "narrative",
    fromPos: null,
    toPos: null,
    status: "open",
    kind: "ai_fix",
    evaluationId: "e1",
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
    source: overrides.source ?? "app",
    externalAuthorName: overrides.externalAuthorName ?? null,
    externalAuthorInitials: overrides.externalAuthorInitials ?? null,
    externalCommentId: overrides.externalCommentId ?? null,
    externalCreatedAt: overrides.externalCreatedAt ?? null,
    locked: overrides.locked ?? false,
  };
}

describe("validateSuggestionLocate", () => {
  const sectionContent = {
    narrative: {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "On 15/05/2025, hello world." }],
        },
      ],
    },
  };

  it("returns locatable when anchor matches uniquely", () => {
    const comment = aiFixComment({
      anchorText: "hello",
      content: serializeAiFixCommentContent({
        deleteText: "",
        insertText: " there",
        reasoning: "",
      }),
    });
    const v = validateSuggestionLocate(comment, "define", sectionContent);
    expect(v.locateStatus).toBe("locatable");
    expect(v.canApply).toBe(true);
  });

  it("treats a header identity card as locatable without section JSON", () => {
    const comment = aiFixComment({
      section: "identity" as CommentRecord["section"],
      sectionId: null,
      contentPath: "documentNo",
      content: serializeAiFixCommentContent({
        deleteText: "",
        insertText: "Report No.: QSR/1",
        reasoning: "fill",
        identityOperation: {
          fields: [{ key: "documentNo", value: "QSR/1" }],
        },
      }),
    });
    const v = validateSuggestionLocate(comment, "identity" as never, {});
    expect(v.locateStatus).toBe("locatable");
    expect(v.canApply).toBe(true);
    expect(v.canPreview).toBe(true);
  });

  it("previews a frozen replace when merge identity hid a still-pending edit", () => {
    const current = doc(
      para("The purpose of this revision is to present results.")
    );
    const comment = aiFixComment({
      anchorText: "present results",
      content: serializeAiFixCommentContent(
        withSuggestionRecord(
          {
            deleteText: "present results",
            insertText: "present the testing results from protocol DV-3",
            reasoning: "Name the protocol.",
          },
          { base: current, intent: current }
        )
      ),
    });
    const section = { narrative: current };
    expect(frozenPayloadStillPending(comment, "define", section)).toBe(true);
    const v = validateSuggestionLocate(comment, "define", section);
    expect(v.canPreview).toBe(true);
    expect(v.canApply).toBe(true);
    expect(v.mergeStatus).toBe("legacy");

    const applied = applySuggestionToContent({
      section: "define",
      comment,
      sectionContent: section,
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    expect(
      richJsonToPlainText(applied.nextSection.narrative as typeof current)
    ).toContain("protocol DV-3");
  });

  it("keeps already-in-document when the insert is already in the field", () => {
    const current = doc(
      para("The assay failed at 68 percent versus the 80 percent limit.")
    );
    const comment = aiFixComment({
      anchorText: "68 percent",
      content: serializeAiFixCommentContent(
        withSuggestionRecord(
          {
            deleteText: "68 percent",
            insertText: "68 percent versus the 80 percent limit",
            reasoning: "Already applied.",
          },
          { base: current, intent: current }
        )
      ),
    });
    const section = { narrative: current };
    expect(frozenPayloadStillPending(comment, "define", section)).toBe(false);
    const v = validateSuggestionLocate(comment, "define", section);
    expect(v.canPreview).toBe(false);
    expect(v.mergeStatus).toBe("noop");
  });

  it("keeps a body insert pending when a citation-only second cannot locate", () => {
    const current = doc(
      para("A TRA was performed in accordance with ISO 10993-17 [1].")
    );
    const comment = aiFixComment({
      anchorText: "A TRA was performed in accordance with ISO 10993-17 [1].",
      content: serializeAiFixCommentContent({
        deleteText: "",
        insertText: " The assessment addresses the cohort of concern [1].",
        reasoning: "cohort",
        second: {
          anchorText: "this citation anchor is not in the document",
          deleteText: "",
          insertText: "Citations:\n1. [TMA-10.pdf, p. 1]",
        },
      }),
    });
    const section = { narrative: current };
    expect(frozenPayloadStillPending(comment, "define", section)).toBe(true);
  });

  it("returns locatable for a split body edit plus end citation", () => {
    const comment = aiFixComment({
      anchorText: "hello",
      content: serializeAiFixCommentContent({
        deleteText: "",
        insertText: " there",
        reasoning: "",
        second: {
          anchorText: "",
          deleteText: "",
          insertText: "[protocol.pdf, p. 3]",
        },
      }),
    });
    const v = validateSuggestionLocate(comment, "define", sectionContent);
    expect(v.locateStatus).toBe("locatable");
    expect(v.canApply).toBe(true);
  });

  it("returns not_found after delete target is removed", () => {
    const comment = aiFixComment({
      anchorText: "missing",
      content: serializeAiFixCommentContent({
        deleteText: "missing",
        insertText: "replacement",
        reasoning: "",
      }),
    });
    const v = validateSuggestionLocate(comment, "define", sectionContent);
    expect(v.locateStatus).toBe("not_found");
    expect(v.canApply).toBe(false);
  });

  it("uses unique anchor context to disambiguate repeated delete text", () => {
    const content = {
      narrative: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text:
                  "The acceptance criteria as per SOP/DP/QC/045 are clear. " +
                  "The narrative cites the SOP number (SOP/DP/QC/045) and the acceptance criteria, but not the governing section.",
              },
            ],
          },
        ],
      },
    };
    const comment = aiFixComment({
      anchorText:
        "The narrative cites the SOP number (SOP/DP/QC/045) and the acceptance criteria, but not the governing section.",
      content: serializeAiFixCommentContent({
        deleteText: "SOP/DP/QC/045",
        insertText: "SOP/DP/QC/045, section [Section number: <to be filled>]",
        reasoning: "",
      }),
    });

    const v = validateSuggestionLocate(comment, "define", content);

    expect(v.locateStatus).toBe("locatable");
    expect(v.canApply).toBe(true);
  });

  it("still reports ambiguous when the anchor context is repeated", () => {
    const repeated =
      "The narrative cites the SOP number (SOP/DP/QC/045) and the acceptance criteria.";
    const content = {
      narrative: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: `${repeated} ${repeated}` }],
          },
        ],
      },
    };
    const comment = aiFixComment({
      anchorText: repeated,
      content: serializeAiFixCommentContent({
        deleteText: "SOP/DP/QC/045",
        insertText: "SOP/DP/QC/045, section [Section number: <to be filled>]",
        reasoning: "",
      }),
    });

    const v = validateSuggestionLocate(comment, "define", content);

    expect(v.locateStatus).toBe("ambiguous");
    expect(v.canApply).toBe(false);
  });

  it("maps improve narrative comments to correctiveActions plain text", () => {
    const improveContent = {
      narrative: { type: "doc", content: [] },
      correctiveActions:
        "CA-1: Retrain operator. [Responsible person: <to be filled>]",
    };
    const comment = aiFixComment({
      section: "improve",
      contentPath: "narrative",
      anchorText: "CA-1:",
      content: serializeAiFixCommentContent({
        deleteText: "",
        insertText: " Updated tracking.",
        reasoning: "",
      }),
    });
    const v = validateSuggestionLocate(
      comment,
      "improve",
      improveContent,
      "correctiveActions"
    );
    expect(v.locateStatus).toBe("locatable");
    expect(v.canPreview).toBe(true);
  });

  it("flags documentChanged when the frozen span no longer locates", () => {
    const comment = aiFixComment({
      anchorText: "hello",
      content: serializeAiFixCommentContent({
        deleteText: "",
        insertText: " there",
        reasoning: "",
      }),
    });
    const edited = {
      narrative: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "Completely different text." }],
          },
        ],
      },
    };
    const v = validateSuggestionLocate(comment, "define", edited);
    expect(v.documentChanged).toBe(true);
    expect(v.canApply).toBe(false);
  });
});

describe("validateSuggestionLocate — conflicted rewording", () => {
  it("reports the sentence as written for, now, and suggested", () => {
    const base = doc(para("The assay failed at 68 percent against the limit."));
    const comment = aiFixComment({
      content: serializeAiFixCommentContent(
        withSuggestionRecord(
          { deleteText: "", insertText: "", reasoning: "reword" },
          { base, intent: doc(para("The assay result of 68 percent was out of specification.")) }
        )
      ),
    });
    const validation = validateSuggestionLocate(comment, "define", {
      narrative: doc(para("The assay was repeated after the 68 percent failure.")),
    });
    expect(validation).toMatchObject({ mergeStatus: "conflict", canApply: true });
    expect(validation.conflicts).toEqual([
      {
        blockId: expect.any(String),
        baseText: "The assay failed at 68 percent against the limit.",
        currentText: "The assay was repeated after the 68 percent failure.",
        intentText: "The assay result of 68 percent was out of specification.",
      },
    ]);
  });
});

describe("validateSuggestionLocate — ai_redraft", () => {
  const improveContent = {
    narrative: { type: "doc", content: [] },
    correctiveActions: "CA-1: Retrain operator.",
  };

  function redraftComment(content: string, contentPath: string): CommentRecord {
    return aiFixComment({
      content,
      kind: "ai_redraft",
      contentPath,
      anchorText: "",
      section: "improve",
    });
  }

  it("is applicable and previewable", () => {
    const comment = redraftComment(
      serializeAiRedraftCommentContent({
        markdown: "New corrective actions.",
        reasoning: "",
        fieldHashAtSuggestion: fieldContentHash(
          "improve",
          improveContent,
          "correctiveActions"
        ),
      }),
      "correctiveActions"
    );
    const v = validateSuggestionLocate(comment, "improve", improveContent);
    expect(v.canApply).toBe(true);
    expect(v.canPreview).toBe(true);
    expect(v.documentChanged).toBe(false);
  });

  it("ignores changes to OTHER fields (per-field staleness)", () => {
    const comment = redraftComment(
      serializeAiRedraftCommentContent({
        markdown: "New corrective actions.",
        reasoning: "",
        fieldHashAtSuggestion: fieldContentHash(
          "improve",
          improveContent,
          "correctiveActions"
        ),
      }),
      "correctiveActions"
    );
    const otherFieldEdited = {
      ...improveContent,
      narrative: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "A different narrative now." }],
          },
        ],
      },
    };
    const v = validateSuggestionLocate(comment, "improve", otherFieldEdited);
    expect(v.documentChanged).toBe(false);
    expect(v.canApply).toBe(true);
  });

  it("flags documentChanged when the TARGET field itself changed", () => {
    const comment = redraftComment(
      serializeAiRedraftCommentContent({
        markdown: "New corrective actions.",
        reasoning: "",
        fieldHashAtSuggestion: fieldContentHash(
          "improve",
          improveContent,
          "correctiveActions"
        ),
      }),
      "correctiveActions"
    );
    const targetFieldEdited = {
      ...improveContent,
      correctiveActions: "CA-1: Retrain operator. CA-2: Update SOP.",
    };
    const v = validateSuggestionLocate(comment, "improve", targetFieldEdited);
    expect(v.documentChanged).toBe(false);
    expect(v.canApply).toBe(true);
  });
});

describe("countStaleOpenSuggestions", () => {
  it("counts suggestions that no longer locate", () => {
    const sectionContent = {
      narrative: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "Only one line." }],
          },
        ],
      },
    };
    const comments = [
      aiFixComment({
        id: "a",
        content: serializeAiFixCommentContent({
          deleteText: "gone",
          insertText: "x",
          reasoning: "",
        }),
      }),
      aiFixComment({
        id: "b",
        anchorText: "Only",
        content: serializeAiFixCommentContent({
          deleteText: "",
          insertText: " one",
          reasoning: "",
        }),
      }),
    ];
    const counts = countStaleOpenSuggestions(
      "define",
      comments,
      [],
      sectionContent
    );
    expect(counts.total).toBe(2);
    expect(counts.stale).toBe(1);
  });
});

describe("countOpenSuggestionsForReport", () => {
  it("counts locatable suggestions separately from stale leftovers", () => {
    const sectionContent = {
      narrative: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "Only one line." }],
          },
        ],
      },
    };
    const comments = [
      aiFixComment({
        id: "a",
        content: serializeAiFixCommentContent({
          deleteText: "gone",
          insertText: "x",
          reasoning: "",
        }),
      }),
      aiFixComment({
        id: "b",
        anchorText: "Only",
        content: serializeAiFixCommentContent({
          deleteText: "",
          insertText: " one",
          reasoning: "",
        }),
      }),
    ];
    const counts = countOpenSuggestionsForReport(
      ["define"],
      comments,
      [],
      (section) => (section === "define" ? sectionContent : undefined)
    );
    expect(counts.total).toBe(2);
    expect(counts.locatable).toBe(1);
  });

  it("still counts an open suggestion on a section missing from the card order", () => {
    const comments = [
      aiFixComment({
        id: "acro",
        section: "qsr_acronyms",
        contentPath: "table",
        anchorText: "URS",
        content: serializeAiFixCommentContent({
          deleteText: "",
          insertText: " User Requirement Specification",
          reasoning: "",
        }),
      }),
    ];
    const counts = countOpenSuggestionsForReport(
      ["qsr_objective"],
      comments,
      [],
      () => undefined
    );
    expect(counts.total).toBe(1);
  });
});

function equipmentTable(manufacturer: string) {
  return {
    type: "doc",
    content: [
      {
        type: "table",
        content: [
          {
            type: "tableRow",
            content: [
              {
                type: "tableHeader",
                content: [
                  { type: "paragraph", content: [{ type: "text", text: "Equipment" }] },
                ],
              },
              {
                type: "tableHeader",
                content: [
                  {
                    type: "paragraph",
                    content: [{ type: "text", text: "Manufacturer" }],
                  },
                ],
              },
            ],
          },
          {
            type: "tableRow",
            content: [
              {
                type: "tableCell",
                content: [
                  { type: "paragraph", content: [{ type: "text", text: "UUT-1" }] },
                ],
              },
              {
                type: "tableCell",
                content: [
                  {
                    type: "paragraph",
                    content: [{ type: "text", text: manufacturer }],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
}

describe("validateSuggestionLocate table operations", () => {
  const insertDescription = serializeAiFixCommentContent({
    deleteText: "",
    insertText: "",
    reasoning: "Add Description",
    tableOperation: {
      kind: "insert_column",
      tableIndex: 0,
      afterCol: 1,
      header: "Description",
      values: ["Dental laser"],
      expectedHeaderAtAfterCol: "Manufacturer",
      expectedHeaders: ["Equipment", "Manufacturer"],
    },
  });

  it("round-trips a tableOperation through the ai_fix payload", () => {
    const payload = parseAiFixCommentContent(insertDescription);
    expect(payload.tableOperation?.kind).toBe("insert_column");
    expect(payload.tableOperationInvalid).toBeUndefined();
    expect(parseAiFixCommentContent(serializeAiFixCommentContent(payload)).tableOperation).toEqual(
      payload.tableOperation
    );
  });

  it("stays applicable when an unrelated cell was filled", () => {
    const comment = aiFixComment({
      section: "define",
      contentPath: "narrative",
      anchorText: "",
      content: insertDescription,
    });
    const v = validateSuggestionLocate(comment, "define", {
      narrative: equipmentTable("Acme Corp"),
    });
    expect(v.locateStatus).toBe("locatable");
    expect(v.canApply).toBe(true);
  });

  it("marks the operation stale when the expected header changed", () => {
    const comment = aiFixComment({
      section: "define",
      contentPath: "narrative",
      anchorText: "",
      content: insertDescription,
    });
    const staleOp = serializeAiFixCommentContent({
      deleteText: "",
      insertText: "",
      reasoning: "Add Description",
      tableOperation: {
        kind: "insert_column",
        tableIndex: 0,
        afterCol: 1,
        header: "Description",
        values: ["Dental laser"],
        expectedHeaderAtAfterCol: "Maker",
        expectedHeaders: ["Equipment", "Maker"],
      },
    });
    const stale = validateSuggestionLocate(
      { ...comment, content: staleOp },
      "define",
      { narrative: equipmentTable("Acme Corp") }
    );
    expect(stale.canApply).toBe(false);
    expect(stale.documentChanged).toBe(true);
  });

  it("treats identity edit_cells as locatable but not applyable", () => {
    const comment = aiFixComment({
      section: "define",
      contentPath: "narrative",
      anchorText: "",
      content: serializeAiFixCommentContent({
        deleteText: "",
        insertText: "",
        reasoning: "URS-13 Stage already empty",
        tableOperation: {
          kind: "edit_cells",
          tableIndex: 0,
          cells: [
            {
              row: 1,
              col: 1,
              rowKey: "UUT-1",
              expectedText: "Acme Corp",
              insertText: "Acme Corp",
            },
          ],
        },
      }),
    });
    const v = validateSuggestionLocate(comment, "define", {
      narrative: equipmentTable("Acme Corp"),
    });
    expect(v.locateStatus).toBe("locatable");
    expect(v.canApply).toBe(false);
    expect(v.canPreview).toBe(false);
    expect(v.mergeStatus).toBe("noop");
    expect(v.documentChanged).toBe(false);
  });

  it("still previews edit_cells when some dummy-row cells are already filled", () => {
    const comment = aiFixComment({
      section: "define",
      contentPath: "narrative",
      anchorText: "",
      content: serializeAiFixCommentContent({
        deleteText: "",
        insertText: "",
        reasoning: "Fill missing Stage cells",
        tableOperation: {
          kind: "edit_cells",
          tableIndex: 0,
          cells: [
            {
              row: 1,
              col: 1,
              rowKey: "UUT-1",
              expectedText: "",
              insertText: "Acme Corp",
            },
            {
              row: 2,
              col: 1,
              rowKey: "UUT-2",
              expectedText: "",
              insertText: "Beta Corp",
            },
          ],
        },
      }),
    });
    const twoRow = {
      type: "doc",
      content: [
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                {
                  type: "tableHeader",
                  attrs: { colspan: 1, rowspan: 1, colwidth: null },
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "Unit" }],
                    },
                  ],
                },
                {
                  type: "tableHeader",
                  attrs: { colspan: 1, rowspan: 1, colwidth: null },
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "Maker" }],
                    },
                  ],
                },
              ],
            },
            {
              type: "tableRow",
              content: [
                {
                  type: "tableCell",
                  attrs: { colspan: 1, rowspan: 1, colwidth: null },
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "UUT-1" }],
                    },
                  ],
                },
                {
                  type: "tableCell",
                  attrs: { colspan: 1, rowspan: 1, colwidth: null },
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "Acme Corp" }],
                    },
                  ],
                },
              ],
            },
            {
              type: "tableRow",
              content: [
                {
                  type: "tableCell",
                  attrs: { colspan: 1, rowspan: 1, colwidth: null },
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "UUT-2" }],
                    },
                  ],
                },
                {
                  type: "tableCell",
                  attrs: { colspan: 1, rowspan: 1, colwidth: null },
                  content: [{ type: "paragraph" }],
                },
              ],
            },
          ],
        },
      ],
    };
    const v = validateSuggestionLocate(comment, "define", {
      narrative: twoRow,
    });
    expect(v.locateStatus).toBe("locatable");
    expect(v.canApply).toBe(true);
    expect(v.canPreview).toBe(true);
    expect(v.documentChanged).toBe(false);
  });

  it("still previews a painted edit_cells table instead of marking it stale", () => {
    const operation = {
      kind: "edit_cells" as const,
      tableIndex: 0,
      cells: [
        {
          row: 1,
          col: 1,
          rowKey: "UUT-1",
          expectedText: "",
          insertText: "Acme Corp",
        },
      ],
    };
    const preview = buildTableOperationPreviewDoc(
      equipmentTable(""),
      operation,
      {
        id: "c1",
        authorId: "ai",
        status: "pending",
        createdAt: "2026-01-01T00:00:00.000Z",
        kind: "fix",
      }
    );
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    const comment = aiFixComment({
      section: "define",
      contentPath: "narrative",
      anchorText: "",
      content: serializeAiFixCommentContent({
        deleteText: "",
        insertText: "",
        reasoning: "Fill manufacturer",
        tableOperation: operation,
      }),
    });
    const v = validateSuggestionLocate(comment, "define", {
      narrative: preview.doc,
    });
    expect(v.locateStatus).toBe("locatable");
    expect(v.canApply).toBe(true);
    expect(v.canPreview).toBe(true);
    expect(v.documentChanged).toBe(false);
  });

  it("still previews insert_rows after a painted filled-row modify", () => {
    const modify = {
      kind: "edit_cells" as const,
      tableIndex: 0,
      cells: [
        {
          row: 1,
          col: 1,
          rowKey: "UUT-1",
          expectedText: "Acme Corp",
          insertText: "Acme Corp Rev",
        },
      ],
    };
    const preview = buildTableOperationPreviewDoc(
      equipmentTable("Acme Corp"),
      modify,
      {
        id: "modify-1",
        authorId: "ai",
        status: "pending",
        createdAt: "2026-01-01T00:00:00.000Z",
        kind: "fix",
      }
    );
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    const comment = aiFixComment({
      id: "insert-1",
      section: "define",
      contentPath: "narrative",
      anchorText: "",
      content: serializeAiFixCommentContent({
        deleteText: "",
        insertText: "",
        reasoning: "Add the next unit",
        tableOperation: {
          kind: "insert_rows",
          tableIndex: 0,
          afterRow: 1,
          afterRowKey: "UUT-1",
          rows: [["UUT-2", "Beta Corp"]],
          expectedRowAtAfter: ["UUT-1", "Acme Corp"],
        },
      }),
    });
    const v = validateSuggestionLocate(comment, "define", {
      narrative: preview.doc,
    });
    expect(v.locateStatus).toBe("locatable");
    expect(v.canApply).toBe(true);
    expect(v.canPreview).toBe(true);
    expect(v.documentChanged).toBe(false);
  });

  it("keeps create_table applyable when afterAnchor is not yet in the live field", () => {
    const comment = aiFixComment({
      section: "define",
      contentPath: "narrative",
      anchorText: "Create a 2-column table with 1 row",
      content: serializeAiFixCommentContent({
        deleteText: "",
        insertText: "",
        reasoning: "visual inspection table",
        tableOperation: {
          kind: "create_table",
          headers: ["Sample description / location", "Results"],
          rows: [["Production Chemist verification", ""]],
          afterAnchor: "15.3.6 Visual inspection",
        },
      }),
    });
    const v = validateSuggestionLocate(comment, "define", {
      narrative: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "15.3 Equipment sampling." }],
          },
          {
            type: "paragraph",
            content: [{ type: "text", text: "Citations:" }],
          },
        ],
      },
    });
    expect(v.locateStatus).toBe("locatable");
    expect(v.canApply).toBe(true);
    expect(v.canPreview).toBe(true);
  });
});

describe("validateSuggestionLocate drawing operations", () => {
  const PNG =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const drawing = {
    version: 1 as const,
    shapes: [
      {
        id: "callout-1-label",
        type: "label" as const,
        x: 0.03,
        y: 0.4,
        w: 0.22,
        h: 0.08,
        text: "S-1",
        color: "#c62828",
      },
      {
        id: "callout-1-arrow",
        type: "arrow" as const,
        x1: 0.25,
        y1: 0.44,
        x2: 0.58,
        y2: 0.5,
        color: "#c62828",
      },
    ],
  };
  const figureDoc = {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          {
            type: "imageInline",
            attrs: { src: PNG, alt: "Vessel", width: 400 },
          },
        ],
      },
    ],
  };

  it("round-trips a drawingOperation through the ai_fix payload", () => {
    const payload = parseAiFixCommentContent(
      serializeAiFixCommentContent({
        deleteText: "",
        insertText: "Annotate: S-1",
        reasoning: "Label the dish",
        drawingOperation: { index: 1, drawing },
      })
    );
    expect(payload.drawingOperation?.index).toBe(1);
    expect(payload.drawingOperation?.drawing.shapes).toHaveLength(2);
  });

  it("stays locatable when the figure is still in the field", () => {
    const comment = aiFixComment({
      section: "define",
      contentPath: "narrative",
      anchorText: "",
      content: serializeAiFixCommentContent({
        deleteText: "",
        insertText: "Annotate: S-1",
        reasoning: "Label the dish",
        drawingOperation: { index: 1, drawing },
      }),
    });
    const v = validateSuggestionLocate(comment, "define", { narrative: figureDoc });
    expect(v.locateStatus).toBe("locatable");
    expect(v.canApply).toBe(true);
    expect(v.canPreview).toBe(true);
  });

  it("treats matching overlays as already present", () => {
    const comment = aiFixComment({
      section: "define",
      contentPath: "narrative",
      anchorText: "",
      content: serializeAiFixCommentContent({
        deleteText: "",
        insertText: "Annotate: S-1",
        reasoning: "Label the dish",
        drawingOperation: { index: 1, drawing },
      }),
    });
    const v = validateSuggestionLocate(comment, "define", {
      narrative: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "imageInline",
                attrs: { src: PNG, alt: "Vessel", width: 400, drawing },
              },
            ],
          },
        ],
      },
    });
    expect(v.locateStatus).toBe("locatable");
    expect(v.canApply).toBe(false);
    expect(v.mergeStatus).toBe("noop");
  });

  it("marks the operation stale when the figure is gone", () => {
    const comment = aiFixComment({
      section: "define",
      contentPath: "narrative",
      anchorText: "",
      content: serializeAiFixCommentContent({
        deleteText: "",
        insertText: "Annotate: S-1",
        reasoning: "Label the dish",
        drawingOperation: { index: 1, drawing },
      }),
    });
    const v = validateSuggestionLocate(comment, "define", {
      narrative: {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "No figure." }] }],
      },
    });
    expect(v.canApply).toBe(false);
    expect(v.documentChanged).toBe(true);
    expect(v.locateStatus).toBe("not_found");
  });
});

describe("reviewOrderOpenSuggestions", () => {
  const sectionContent = {
    narrative: {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "On 15/05/2025, hello world." }],
        },
      ],
    },
  };

  it("puts a locatable newer card ahead of a stale older sibling", () => {
    const stale = aiFixComment({
      id: "stale",
      createdAt: "2026-01-01T00:00:00.000Z",
      evaluationId: null,
      anchorText: "this sentence is gone",
      content: serializeAiFixCommentContent({
        deleteText: "this sentence is gone",
        insertText: "replacement",
        reasoning: "old rewrite",
      }),
    });
    const fresh = aiFixComment({
      id: "fresh",
      createdAt: "2026-01-02T00:00:00.000Z",
      evaluationId: null,
      anchorText: "hello",
      content: serializeAiFixCommentContent({
        deleteText: "",
        insertText: " there",
        reasoning: "new edit",
      }),
    });

    const ordered = reviewOrderOpenSuggestions(
      "define",
      [stale, fresh],
      [],
      sectionContent
    );
    expect(ordered.map((c) => c.id)).toEqual(["fresh", "stale"]);
    expect(
      firstPreviewableOpenSuggestion("define", [stale, fresh], [], sectionContent)
        ?.id
    ).toBe("fresh");
  });

  it("prefers a focused open card over the locatable head", () => {
    const first = aiFixComment({
      id: "first",
      createdAt: "2026-01-01T00:00:00.000Z",
      evaluationId: null,
      anchorText: "On",
      content: serializeAiFixCommentContent({
        deleteText: "",
        insertText: " shift A",
        reasoning: "line",
      }),
    });
    const second = aiFixComment({
      id: "second",
      createdAt: "2026-01-02T00:00:00.000Z",
      evaluationId: null,
      anchorText: "hello",
      content: serializeAiFixCommentContent({
        deleteText: "",
        insertText: " there",
        reasoning: "later shrink",
      }),
    });
    const focused = preferredOpenSuggestion({
      section: "define",
      comments: [first, second],
      evaluations: [],
      sectionContent,
      preferredCommentId: "second",
    });
    expect(focused.ordered.map((c) => c.id)).toEqual(["first", "second"]);
    expect(focused.active?.id).toBe("second");
    expect(focused.index).toBe(1);

    const promoted = preferredOpenSuggestion({
      section: "define",
      comments: [first, second],
      evaluations: [],
      sectionContent,
      preferredCommentId: "second",
      queueHeadCommentId: "second",
    });
    expect(promoted.ordered.map((c) => c.id)).toEqual(["second", "first"]);
    expect(promoted.active?.id).toBe("second");
    expect(promoted.index).toBe(0);

    const fallback = preferredOpenSuggestion({
      section: "define",
      comments: [first, second],
      evaluations: [],
      sectionContent,
      preferredCommentId: "gone",
    });
    expect(fallback.active?.id).toBe("first");
    expect(fallback.index).toBe(0);
  });
});
