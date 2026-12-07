import { describe, expect, it, vi, beforeEach } from "vitest";
import type { JSONContent } from "@tiptap/core";
import type { SectionType } from "@/db/schema";
import type { CommentRecord } from "@/types/report";
import {
  acceptSuggestion,
  applySuggestionToContent,
  dismissSuggestion,
  IdentityDuplicateError,
  patchSection,
  SectionPersistError,
} from "@/lib/suggestions/accept-suggestion";
import { buildTableOperationPreviewDoc } from "@/lib/suggestions/table-preview";
import { suggestionInsertMarkName } from "@/lib/tiptap/suggestion-marks";
import {
  injectSuggestionMarks,
  stripPendingSuggestionsExcept,
} from "@/lib/tiptap/suggestion-inject";
import { flattenForAnchor } from "@/lib/suggestions/locator";
import { serializeAiFixCommentContent } from "@/lib/ai/suggestion-gating";
import { seededTableDoc } from "@/lib/document-types/design-verification/sections";
import {
  ELR_MONITORING_HEADERS,
  EMPTY_ELR_CONTENT,
} from "@/lib/document-types/elr/sections";
import { applyTableOperation } from "@/lib/suggestions/table-operation";
import { getRichFieldValue } from "@/lib/suggestions/rich-field-value";

const reportId = "report-1";
const comment: CommentRecord = {
  id: "c1",
  reportId,
  parentId: null,
  sectionId: "s1",
  section: "define",
  authorId: "ai",
  content: JSON.stringify({
    deleteText: "DD/MM/YYYY",
    insertText: "[detection date: <to be filled>]",
    reasoning: "date missing",
  }),
  anchorText:
    "On dated DD/MM/YYYY at approximately HH:MM hrs, while performing routine operation.",
  contentPath: "narrative",
  fromPos: null,
  toPos: null,
  status: "open",
  kind: "ai_fix",
  source: "ai",
  externalAuthorName: null,
  externalAuthorInitials: null,
  externalCommentId: null,
  externalCreatedAt: null,
  locked: false,
  evaluationId: null,
  createdAt: "2026-01-01T00:00:00.000Z",
};

const sectionContent = {
  narrative: {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          {
            type: "text",
            text: "On dated DD/MM/YYYY at approximately HH:MM hrs, while performing routine operation.",
          },
        ],
      },
    ],
  },
};

describe("acceptSuggestion / dismissSuggestion (one writer)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("accept applies then saves then resolves — identical nextSection for any surface", async () => {
    const fetches: Array<{ url: string; body: unknown }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const body = init?.body ? JSON.parse(String(init.body)) : null;
        fetches.push({ url: String(url), body });
        return { ok: true, json: async () => ({}) } as Response;
      })
    );

    const a = await acceptSuggestion({
      reportId,
      section: "define",
      comment,
      sectionContent: structuredClone(sectionContent),
    });
    const b = await acceptSuggestion({
      reportId,
      section: "define",
      comment,
      sectionContent: structuredClone(sectionContent),
    });

    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    if (a.ok && b.ok) {
      expect(a.nextSection).toEqual(b.nextSection);
      const text = JSON.stringify(a.nextSection);
      expect(text).toContain("<detection date>");
      expect(text).not.toContain("DD/MM/YYYY");
    }

    // First accept: section PATCH then comment PATCH
    expect(fetches[0]?.url).toContain("/sections/define");
    expect(fetches[1]?.url).toContain("/comments/c1");
    expect(fetches[1]?.body).toEqual({ status: "resolved" });
  });

  it("tracked_change apply keeps insert/delete marks as accepted revisions", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({}) }) as Response)
    );

    const result = await acceptSuggestion({
      reportId,
      section: "body",
      comment: { ...comment, section: "body" },
      sectionContent: structuredClone(sectionContent),
      applyMode: "tracked_change",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const json = JSON.stringify(result.nextSection);
    expect(json).toContain("suggestionInsert");
    expect(json).toContain("suggestionDelete");
    expect(json).toContain('"status":"accepted"');
    expect(json).not.toContain('"status":"pending"');
    expect(json).toContain("DD/MM/YYYY");
    expect(json).toContain("<detection date>");
  });

  it("tracked_change accept of an already-injected preview commits marks so they survive strip", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({}) }) as Response)
    );

    const bodyComment = { ...comment, section: "body" as const };
    const payload = JSON.parse(bodyComment.content) as {
      deleteText: string;
      insertText: string;
    };
    const preview = injectSuggestionMarks(
      structuredClone(sectionContent.narrative),
      {
        anchorText: bodyComment.anchorText ?? "",
        deleteText: payload.deleteText,
        insertText: payload.insertText,
      },
      {
        id: bodyComment.id,
        authorId: "ai",
        status: "pending",
        createdAt: bodyComment.createdAt,
        kind: "fix",
      }
    );
    expect(preview.located).toBe(true);

    const result = await acceptSuggestion({
      reportId,
      section: "body",
      comment: bodyComment,
      sectionContent: { narrative: preview.doc },
      applyMode: "tracked_change",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const narrative = (result.nextSection.narrative ?? result.nextSection) as JSONContent;
    const json = JSON.stringify(narrative);
    expect(json).toContain('"status":"accepted"');
    const stripped = stripPendingSuggestionsExcept(narrative, null);
    expect(JSON.stringify(stripped)).toContain("suggestionInsert");
    expect(JSON.stringify(stripped)).toContain("<detection date>");
  });

  it("accept leaves comment open when locate fails (no status flip)", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const result = await acceptSuggestion({
      reportId,
      section: "define",
      comment: {
        ...comment,
        anchorText: "text that is not in the document",
        content: JSON.stringify({
          deleteText: "missing",
          insertText: "x",
          reasoning: "x",
        }),
      },
      sectionContent: structuredClone(sectionContent),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not_found");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("leaves a conflicted card open and writes nothing; Apply anyway resolves it", async () => {
    const fetches: Array<{ url: string; body: unknown }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const body = init?.body ? JSON.parse(String(init.body)) : null;
        fetches.push({ url: String(url), body });
        return { ok: true, json: async () => ({}) } as Response;
      })
    );

    const baseText = "The assay failed at 68 percent.";
    const para = (text: string) => ({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text }],
        },
      ],
    });
    const conflicted = {
      ...comment,
      id: "conflict-1",
      content: JSON.stringify({
        deleteText: "failed at 68 percent",
        insertText: "is invalid and will be repeated",
        reasoning: "invalid",
        suggestionBase: para(baseText),
        suggestionIntent: para("The assay is invalid and will be repeated."),
      }),
      anchorText: "failed at 68 percent",
    };

    const sectionContent = { narrative: para("The assay passed after retest.") };
    const result = await acceptSuggestion({
      reportId,
      section: "define",
      comment: conflicted,
      sectionContent,
    });
    expect(result).toEqual({ ok: false, reason: "conflict" });
    expect(fetches).toEqual([]);

    const forced = await acceptSuggestion({
      reportId,
      section: "define",
      comment: conflicted,
      sectionContent,
      force: true,
    });
    expect(forced.ok).toBe(true);
    if (forced.ok) {
      expect(JSON.stringify(forced.nextSection)).toContain("invalid and will be repeated");
    }
    const commentPatch = fetches.find((row) =>
      row.url.includes("/comments/conflict-1")
    );
    expect(commentPatch?.body).toMatchObject({ status: "resolved" });
  });

  it("accept returns save_failed with SectionPersistError on 403", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 403, json: async () => ({ error: "Forbidden" }) }) as Response)
    );

    const result = await acceptSuggestion({
      reportId,
      section: "define",
      comment,
      sectionContent: structuredClone(sectionContent),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("save_failed");
      expect(result.error).toBeInstanceOf(SectionPersistError);
      expect((result.error as Error).message).toBe(
        "You can't save changes to this report."
      );
    }
  });

  it("dismiss flips status without requiring locate", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({}) }) as Response)
    );

    const result = await dismissSuggestion({
      reportId,
      section: "define",
      comment,
      sectionContent: structuredClone(sectionContent),
    });
    expect(result.ok).toBe(true);
  });
});

function equipmentTable(manufacturer: string) {
  return {
    narrative: {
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
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "Equipment" }],
                    },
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
    },
  };
}

describe("acceptSuggestion table operations", () => {
  const tableComment: CommentRecord = {
    ...comment,
    content: JSON.stringify({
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
    }),
    anchorText: "Add “Description” column; populate 1 row",
    contentPath: "narrative",
  };

  it("applies a column insert against concurrently filled cells and keeps them", async () => {
    const fetches: Array<{ url: string; body: unknown }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const body = init?.body ? JSON.parse(String(init.body)) : null;
        fetches.push({ url: String(url), body });
        return { ok: true, json: async () => ({}) } as Response;
      })
    );

    const result = await acceptSuggestion({
      reportId,
      section: "define",
      comment: tableComment,
      sectionContent: equipmentTable("Acme Corp"),
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const text = JSON.stringify(result.nextSection);
    expect(text).toContain("Acme Corp");
    expect(text).toContain("Description");
    expect(text).toContain("Dental laser");
    expect(fetches[0]?.url).toContain("/sections/define");
    expect(fetches[1]?.url).toContain("/comments/c1");
    expect(fetches[1]?.body).toEqual({ status: "resolved" });
  });

  it("leaves the comment open when table preconditions no longer match", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const result = await acceptSuggestion({
      reportId,
      section: "define",
      comment: {
        ...tableComment,
        content: JSON.stringify({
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
        }),
      },
      sectionContent: equipmentTable("Acme Corp"),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not_found");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("commits a painted edit_cells preview instead of treating expectedText as stale", () => {
    const operation = {
      kind: "edit_cells" as const,
      tableIndex: 0,
      cells: [
        { row: 1, col: 0, expectedText: "", insertText: "1" },
        { row: 1, col: 1, expectedText: "", insertText: "12/01/25 [1]" },
      ],
    };
    const seeded = seededTableDoc(["Sr. No.", "Date"]);
    const preview = buildTableOperationPreviewDoc(seeded, operation, {
      id: "preview-fill",
      authorId: "ai",
      status: "pending",
      createdAt: "2026-09-16T15:30:20.584Z",
      kind: "fix",
    });
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;

    const fillComment: CommentRecord = {
      ...comment,
      id: "preview-fill",
      section: "elr_breakdowns",
      contentPath: "table",
      content: JSON.stringify({
        deleteText: "",
        insertText: "",
        reasoning: "Populate Row 1",
        tableOperation: operation,
      }),
      anchorText: "Update 2 table cells",
    };

    const result = applySuggestionToContent({
      section: "elr_breakdowns",
      comment: fillComment,
      sectionContent: { table: preview.doc },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const json = JSON.stringify(result.nextSection);
    expect(json).toContain("12/01/25 [1]");
    expect(json).not.toContain(suggestionInsertMarkName);
  });

  it("returns noop for identity edit_cells", () => {
    const operation = {
      kind: "edit_cells" as const,
      tableIndex: 0,
      cells: [
        { row: 1, col: 0, expectedText: "", insertText: "" },
      ],
    };
    const identityComment: CommentRecord = {
      ...comment,
      id: "identity-fill",
      section: "elr_breakdowns",
      contentPath: "table",
      content: JSON.stringify({
        deleteText: "",
        insertText: "",
        reasoning: "No change",
        tableOperation: operation,
      }),
      anchorText: "Update 1 table cell",
    };
    const result = applySuggestionToContent({
      section: "elr_breakdowns",
      comment: identityComment,
      sectionContent: { table: seededTableDoc(["Sr. No.", "Date"]) },
    });
    expect(result).toEqual({ ok: false, reason: "noop" });
  });
});

describe("acceptSuggestion split citation", () => {
  it("applies the body change and appends the citation", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({}) }) as Response)
    );

    const result = await acceptSuggestion({
      reportId,
      section: "define",
      comment: {
        ...comment,
        content: JSON.stringify({
          deleteText: "",
          insertText: " The measured value was 9.8 W.",
          reasoning: "Adds the reading and parks the cite",
          second: {
            anchorText: "",
            deleteText: "",
            insertText: "[protocol.pdf, p. 3]",
          },
        }),
        anchorText: "while performing routine operation.",
      },
      sectionContent: structuredClone(sectionContent),
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const text = JSON.stringify(result.nextSection);
    expect(text).toContain("The measured value was 9.8 W.");
    expect(text).toContain("Citations:");
    expect(text).toContain("[protocol.pdf, p. 3]");
  });
});

describe("acceptSuggestion supersession", () => {
  it("dismisses older contained siblings instead of applying them", async () => {
    const fetches: Array<{ url: string; body: unknown }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        fetches.push({
          url: String(url),
          body: init?.body ? JSON.parse(String(init.body)) : null,
        });
        return { ok: true, json: async () => ({}) } as Response;
      })
    );

    const narrative = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "On 01/01/2026 a deviation was observed. The result exceeded limits.",
            },
          ],
        },
      ],
    };
    const older: CommentRecord = {
      ...comment,
      id: "old",
      content: JSON.stringify({
        deleteText: "deviation was observed",
        insertText: "issue was seen",
        reasoning: "narrow",
      }),
      anchorText: "a deviation was observed",
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    const newer: CommentRecord = {
      ...comment,
      id: "new",
      content: JSON.stringify({
        deleteText: "a deviation was observed. The result",
        insertText: "the issue was logged. The result",
        reasoning: "cover",
      }),
      anchorText: "a deviation was observed. The result",
      createdAt: "2026-01-01T00:01:00.000Z",
    };

    const result = await acceptSuggestion({
      reportId,
      section: "define",
      comment: newer,
      sectionContent: { narrative },
      openComments: [older, newer],
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.dismissed.map((row) => row.id)).toEqual(["old"]);
    expect(result.dismissed[0]?.status).toBe("dismissed");
    expect(result.dismissed[0]?.content).toContain("superseded_by:new");
    const dismissedPatch = fetches.find(
      (call) => call.url.includes("/comments/old")
    );
    expect(dismissedPatch?.body).toMatchObject({
      status: "dismissed",
    });
  });
});

describe("acceptSuggestion same-turn table pair", () => {
  function labels(content: Record<string, unknown>): string[] {
    const doc = content.narrative as JSONContent;
    return (doc.content ?? []).map((block) => {
      if (block.type === "table") {
        const text = flattenForAnchor(block).text.replace(/\s+/g, " ").trim();
        return text.startsWith("VCS") ? "new-table" : "existing-table";
      }
      const text = flattenForAnchor(block).text.replace(/\s+/g, " ").trim();
      if (/^citations:?$/i.test(text)) return "citations";
      return text || block.type || "";
    });
  }

  const existingTable: JSONContent = {
    type: "table",
    content: [
      {
        type: "tableRow",
        content: [
          {
            type: "tableCell",
            content: [
              { type: "paragraph", content: [{ type: "text", text: "Req" }] },
            ],
          },
        ],
      },
    ],
  };

  const field = {
    narrative: {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "Purpose of this verification." }],
        },
        existingTable,
        {
          type: "paragraph",
          content: [{ type: "text", text: "Citations:" }],
        },
        {
          type: "paragraph",
          content: [{ type: "text", text: "1. [protocol.pdf, p. 1]" }],
        },
      ],
    },
  };

  const leadIn: CommentRecord = {
    ...comment,
    id: "lead",
    section: "purpose",
    content: JSON.stringify({
      deleteText: "",
      insertText: "The VCS mapping follows.",
      reasoning: "intro",
      pairedBlockSuggestionId: "tbl",
      placeBeforePairedBlock: "table",
    }),
    anchorText: "",
    contentPath: "narrative",
  };

  const tableCard: CommentRecord = {
    ...comment,
    id: "tbl",
    section: "purpose",
    content: JSON.stringify({
      deleteText: "",
      insertText: "",
      reasoning: "table",
      tableOperation: {
        kind: "create_table",
        headers: ["VCS", "Meaning"],
        rows: [["1", "Design"]],
      },
      placeAfterSuggestionId: "lead",
    }),
    anchorText: "Create a 2-column table with 1 row",
    contentPath: "narrative",
  };

  it("accepts the table card and still lands intro then table before Citations", async () => {
    const fetches: Array<{ url: string; body: unknown }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const body = init?.body ? JSON.parse(String(init.body)) : null;
        fetches.push({ url: String(url), body });
        return { ok: true, json: async () => ({}) } as Response;
      })
    );

    const result = await acceptSuggestion({
      reportId,
      section: "purpose",
      comment: tableCard,
      sectionContent: field,
      openComments: [leadIn, tableCard],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const order = labels(result.nextSection);
    expect(order.indexOf("existing-table")).toBeGreaterThanOrEqual(0);
    expect(order.indexOf("The VCS mapping follows.")).toBeGreaterThan(
      order.indexOf("existing-table")
    );
    expect(order.indexOf("new-table")).toBeGreaterThan(
      order.indexOf("The VCS mapping follows.")
    );
    expect(order.indexOf("citations")).toBeGreaterThan(order.indexOf("new-table"));
    const resolved = fetches.filter((call) =>
      String(call.body && (call.body as { status?: string }).status) ===
      "resolved"
    );
    expect(resolved).toHaveLength(2);
  });

  it("accepts a table afterAnchor by applying the open heading first", async () => {
    const fetches: Array<{ url: string; body: unknown }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const body = init?.body ? JSON.parse(String(init.body)) : null;
        fetches.push({ url: String(url), body });
        return { ok: true, json: async () => ({}) } as Response;
      })
    );
    const heading: CommentRecord = {
      ...comment,
      id: "lead-visual",
      section: "purpose",
      content: JSON.stringify({
        deleteText: "",
        insertText: "15.3.6 Visual inspection\nAs a primary verification of equipment cleanliness.",
        reasoning: "heading",
      }),
      anchorText: "",
      contentPath: "narrative",
    };
    const tableWithAnchor: CommentRecord = {
      ...comment,
      id: "tbl-visual",
      section: "purpose",
      content: JSON.stringify({
        deleteText: "",
        insertText: "",
        reasoning: "table",
        tableOperation: {
          kind: "create_table",
          headers: ["VCS", "Meaning"],
          rows: [["1", "Design"]],
          afterAnchor: "15.3.6 Visual inspection",
        },
      }),
      anchorText: "Create a 2-column table with 1 row",
      contentPath: "narrative",
    };
    const result = await acceptSuggestion({
      reportId,
      section: "purpose",
      comment: tableWithAnchor,
      sectionContent: field,
      openComments: [heading, tableWithAnchor],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const order = labels(result.nextSection);
    expect(order.some((label) => label.includes("15.3.6 Visual inspection"))).toBe(
      true
    );
    expect(order.indexOf("new-table")).toBeGreaterThan(
      order.findIndex((label) => label.includes("15.3.6 Visual inspection"))
    );
    const resolved = fetches.filter(
      (call) =>
        String(call.body && (call.body as { status?: string }).status) ===
        "resolved"
    );
    expect(resolved).toHaveLength(2);
  });

  it("still lands create_table when afterAnchor is missing and there is no heading card", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({}) }) as Response)
    );
    const orphanTable: CommentRecord = {
      ...comment,
      id: "tbl-orphan",
      section: "purpose",
      content: JSON.stringify({
        deleteText: "",
        insertText: "",
        reasoning: "table",
        tableOperation: {
          kind: "create_table",
          headers: ["VCS", "Meaning"],
          rows: [["1", "Design"]],
          afterAnchor: "15.3.6 Visual inspection",
        },
      }),
      anchorText: "Create a 2-column table with 1 row",
      contentPath: "narrative",
    };
    const result = await acceptSuggestion({
      reportId,
      section: "purpose",
      comment: orphanTable,
      sectionContent: field,
      openComments: [orphanTable],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(labels(result.nextSection)).toContain("new-table");
  });

  it("does not dismiss the sibling when one card is ignored", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({}) }) as Response)
    );
    const result = await dismissSuggestion({
      reportId,
      section: "purpose",
      comment: tableCard,
      sectionContent: field,
    });
    expect(result.ok).toBe(true);
    expect(JSON.stringify(result.ok ? result.nextSection : null)).not.toContain(
      "The VCS mapping follows."
    );
  });
});

describe("acceptSuggestion table caption cascade", () => {
  it("PATCHes later tables when a mid-document grid is filled", async () => {
    const fetches: Array<{ url: string }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        fetches.push({ url: String(url) });
        return { ok: true, json: async () => ({}) } as Response;
      })
    );

    const monitoring = applyTableOperation(
      seededTableDoc([...ELR_MONITORING_HEADERS]),
      {
        kind: "edit_cells",
        tableIndex: 0,
        cells: [{ row: 1, col: 0, insertText: "1" }],
      },
      { section: "elr_monitoring", targetField: "table", existingTableCount: 1 }
    );
    expect(monitoring.ok).toBe(true);
    if (!monitoring.ok) return;

    const fillComment: CommentRecord = {
      ...comment,
      id: "media-fill-fill",
      section: "elr_media_fill",
      contentPath: "table",
      content: serializeAiFixCommentContent({
        deleteText: "",
        insertText: "",
        reasoning: "Fill media fill",
        tableOperation: {
          kind: "edit_cells",
          tableIndex: 0,
          cells: [{ row: 1, col: 0, insertText: "APS-1" }],
        },
      }),
      anchorText: "fill",
    };

    const result = await acceptSuggestion({
      reportId,
      section: "elr_media_fill",
      comment: fillComment,
      sectionContent: EMPTY_ELR_CONTENT.elr_media_fill as Record<string, unknown>,
      documentType: "equipment_lifecycle_report",
      reportSections: {
        elr_abbreviations: EMPTY_ELR_CONTENT.elr_abbreviations,
        elr_media_fill: EMPTY_ELR_CONTENT.elr_media_fill,
        elr_monitoring: { table: monitoring.doc },
      },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(flattenForAnchor(getRichFieldValue(result.nextSection, "table")).text).toContain(
      "Table 2."
    );
    expect(result.nextRelatedSections?.elr_monitoring).toBeDefined();
    expect(
      flattenForAnchor(
        getRichFieldValue(
          result.nextRelatedSections!.elr_monitoring!,
          "table"
        )
      ).text
    ).toContain("Table 3. Monitoring records");
    expect(fetches.some((row) => row.url.includes("/sections/elr_media_fill"))).toBe(
      true
    );
    expect(fetches.some((row) => row.url.includes("/sections/elr_monitoring"))).toBe(
      true
    );
  });
});

describe("patchSection", () => {
  it("uses keepalive so Apply can finish after Back", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal("fetch", fetchMock);

    await patchSection("report-1", "define", {
      narrative: { type: "doc", content: [] },
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/reports/report-1/sections/define",
      expect.objectContaining({
        method: "PATCH",
        keepalive: true,
      })
    );
    vi.unstubAllGlobals();
  });
});

describe("acceptSuggestion identity header card", () => {
  const identityComment: CommentRecord = {
    ...comment,
    id: "ident-1",
    sectionId: null,
    section: "identity" as CommentRecord["section"],
    contentPath: "documentNo",
    content: serializeAiFixCommentContent({
      deleteText: "",
      insertText: "Report No.: QSR/GLR-1301",
      reasoning: "Copied from the protocol cover.",
      identityOperation: {
        fields: [{ key: "documentNo", value: "QSR/GLR-1301" }],
      },
      suggestionBase: { documentNo: "" },
      suggestionIntent: { documentNo: "QSR/GLR-1301" },
    }),
  };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("PATCHes the report row then resolves the card", async () => {
    const fetches: Array<{ url: string; status?: number; body: unknown }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const body = init?.body ? JSON.parse(String(init.body)) : null;
        fetches.push({ url: String(url), body });
        return {
          ok: true,
          status: 200,
          json: async () => ({
            report: {
              documentNo: "QSR/GLR-1301",
              metadata: {},
              updatedAt: "2026-10-01T15:00:02.000Z",
            },
          }),
        } as Response;
      })
    );

    const result = await acceptSuggestion({
      reportId,
      section: "identity" as SectionType,
      comment: identityComment,
      sectionContent: {},
      documentType: "qualification_summary_report",
      identityCurrent: {
        documentNo: "",
        date: "2026-01-01T00:00:00.000Z",
        metadata: {},
      },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.nextIdentity).toMatchObject({
      documentNo: "QSR/GLR-1301",
      updatedAt: "2026-10-01T15:00:02.000Z",
    });
    expect(fetches[0]?.url).toBe("/api/reports/report-1");
    expect(fetches[0]?.body).toMatchObject({ documentNo: "QSR/GLR-1301" });
    expect(fetches[1]?.url).toContain("/comments/ident-1");
    expect(fetches[1]?.body).toEqual({ status: "resolved" });
  });

  it("returns ELR period dates and a clock so Apply can hydrate the header", async () => {
    const elrComment: CommentRecord = {
      ...identityComment,
      content: serializeAiFixCommentContent({
        deleteText: "",
        insertText: "ELR period — from: 01/04/2025; ELR period — to: 31/03/2026",
        reasoning: "FY window from the last PRQ.",
        identityOperation: {
          fields: [
            { key: "periodFrom", value: "01/04/2025" },
            { key: "periodTo", value: "31/03/2026" },
          ],
        },
        suggestionBase: { periodFrom: "", periodTo: "" },
        suggestionIntent: {
          periodFrom: "01/04/2025",
          periodTo: "31/03/2026",
        },
      }),
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          report: {
            metadata: {
              periodFrom: "01/04/2025",
              periodTo: "31/03/2026",
            },
            updatedAt: "2026-10-01T15:00:02.000Z",
          },
        }),
      }) as Response)
    );

    const result = await acceptSuggestion({
      reportId,
      section: "identity" as SectionType,
      comment: elrComment,
      sectionContent: {},
      documentType: "equipment_lifecycle_report",
      identityCurrent: {
        documentNo: "S/PR/070",
        date: "2026-01-01T00:00:00.000Z",
        metadata: {},
      },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.nextIdentity).toMatchObject({
      metadata: {
        periodFrom: "01/04/2025",
        periodTo: "31/03/2026",
      },
      updatedAt: "2026-10-01T15:00:02.000Z",
    });
  });

  it("stamps updatedAt when the PATCH JSON omits it", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-01T15:00:03.000Z"));
    try {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({
          ok: true,
          status: 200,
          json: async () => ({
            report: { documentNo: "QSR/GLR-1301", metadata: {} },
          }),
        }) as Response)
      );

      const result = await acceptSuggestion({
        reportId,
        section: "identity" as SectionType,
        comment: identityComment,
        sectionContent: {},
        documentType: "qualification_summary_report",
        identityCurrent: {
          documentNo: "",
          date: "2026-01-01T00:00:00.000Z",
          metadata: {},
        },
      });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.nextIdentity?.documentNo).toBe("QSR/GLR-1301");
      expect(result.nextIdentity?.updatedAt).toBe("2026-10-01T15:00:03.000Z");
    } finally {
      vi.useRealTimers();
    }
  });

  it("fails the whole apply when the document number is taken", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 409,
        json: async () => ({}),
      }) as Response)
    );

    const result = await acceptSuggestion({
      reportId,
      section: "identity" as SectionType,
      comment: identityComment,
      sectionContent: {},
      documentType: "qualification_summary_report",
      identityCurrent: {
        documentNo: "",
        date: "2026-01-01T00:00:00.000Z",
        metadata: {},
      },
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("duplicate_document_no");
    expect(result.error).toBeInstanceOf(IdentityDuplicateError);
  });
});

describe("applySuggestionToContent drawing operations", () => {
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
    ],
  };
  const figureField = {
    narrative: {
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
    },
  };
  const drawingComment: CommentRecord = {
    ...comment,
    id: "draw-1",
    content: serializeAiFixCommentContent({
      deleteText: "",
      insertText: "Annotate: S-1",
      reasoning: "Label the dish",
      drawingOperation: { index: 1, drawing },
    }),
    anchorText: "",
  };

  it("writes overlay onto the figure", () => {
    const result = applySuggestionToContent({
      section: "define",
      comment: drawingComment,
      sectionContent: figureField,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const node = (
      result.nextSection.narrative as {
        content: Array<{ content: Array<{ attrs: { drawing: unknown } }> }>;
      }
    ).content[0]!.content[0]!;
    expect(node.attrs.drawing).toEqual(drawing);
  });

  it("no-ops when the overlay is already present", () => {
    const result = applySuggestionToContent({
      section: "define",
      comment: drawingComment,
      sectionContent: {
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
      },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("noop");
  });
});
