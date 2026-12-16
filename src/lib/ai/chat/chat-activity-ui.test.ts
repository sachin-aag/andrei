import { describe, expect, it } from "vitest";
import {
  buildChatActivityBlocks,
  documentReviewActivityNode,
  readChatToolPart,
} from "@/lib/ai/chat/chat-activity-ui";

function toolPart(
  toolName: string,
  state: string,
  input?: Record<string, unknown>,
  output?: Record<string, unknown>
) {
  return {
    type: `tool-${toolName}`,
    state,
    toolCallId: `call_${toolName}`,
    input,
    output,
  };
}

describe("buildChatActivityBlocks", () => {
  it("groups consecutive document tools into one surface line", () => {
    const blocks = buildChatActivityBlocks([
      toolPart("search_documents", "output-available", undefined, {
        seenPages: [{ filename: "Protocol.pdf", pageNumber: 3 }],
        results: [{ filename: "Protocol.pdf", pageNumber: 3 }],
      }),
      toolPart(
        "read_document_page",
        "output-available",
        { pageNumber: 3, attachmentId: "att_1" },
        { page: { filename: "Protocol.pdf", pageNumber: 3 } }
      ),
      toolPart(
        "read_document_page",
        "output-available",
        { pageNumber: 4, attachmentId: "att_1" },
        { page: { filename: "Protocol.pdf", pageNumber: 4 } }
      ),
    ] as never);

    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.kind).toBe("activity");
    if (blocks[0]?.kind !== "activity") return;
    expect(blocks[0].node.kind).toBe("documents");
    expect(blocks[0].node.label).toBe("Read Protocol.pdf · pages 3–4");
    expect(blocks[0].node.expandable).toBe(true);
    expect(blocks[0].node.children).toHaveLength(2);
    expect(blocks[0].node.children).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: "Searched Protocol.pdf" }),
        expect.objectContaining({ label: "Read Protocol.pdf · pages 3–4" }),
      ])
    );
  });

  it("names the attachment on a search-only line", () => {
    const blocks = buildChatActivityBlocks([
      toolPart("search_documents", "output-available", undefined, {
        seenPages: [
          { filename: "Assay COA.pdf", pageNumber: 1 },
          { filename: "Assay COA.pdf", pageNumber: 4 },
        ],
      }),
    ] as never);

    expect(blocks).toHaveLength(1);
    if (blocks[0]?.kind !== "activity") return;
    expect(blocks[0].node.label).toBe("Searched Assay COA.pdf");
    expect(blocks[0].node.children[0]).toEqual(
      expect.objectContaining({ label: "Searched Assay COA.pdf" })
    );
  });

  it("resolves a pending page read from the attachment id lookup", () => {
    const blocks = buildChatActivityBlocks(
      [
        toolPart("read_document_page", "input-available", {
          pageNumber: 2,
          attachmentId: "att_protocol",
        }),
      ] as never,
      new Map([["att_protocol", "Protocol.pdf"]])
    );

    expect(blocks).toHaveLength(1);
    if (blocks[0]?.kind !== "activity") return;
    expect(blocks[0].node.pending).toBe(true);
    expect(blocks[0].node.label).toBe("Reading Protocol.pdf · page 2…");
    expect(blocks[0].node.expandable).toBe(false);
    expect(blocks[0].node.children[0]).toEqual(
      expect.objectContaining({
        label: "Reading Protocol.pdf · page 2…",
      })
    );
  });

  it("updates the pending document count while reads stream in", () => {
    const blocks = buildChatActivityBlocks([
      toolPart("search_documents", "output-available"),
      toolPart("read_document_page", "input-available", { pageNumber: 2 }),
    ] as never);

    const activity = blocks[0];
    expect(activity?.kind).toBe("activity");
    if (activity?.kind !== "activity") return;
    expect(activity.node.pending).toBe(true);
    expect(activity.node.label).toBe("Searching and reading 2 documents…");
  });

  it("nests interleaved thoughts inside the document group", () => {
    const blocks = buildChatActivityBlocks([
      toolPart("search_documents", "output-available"),
      { type: "reasoning", text: "Checking the protocol appendix.", state: "done" },
      toolPart("read_document_page", "output-available", { pageNumber: 8 }),
    ] as never);

    expect(blocks).toHaveLength(1);
    if (blocks[0]?.kind !== "activity") return;
    expect(blocks[0].node.children).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "thought", text: "Checking the protocol appendix." }),
        expect.objectContaining({ kind: "detail", label: expect.stringContaining("Read page 8") }),
      ])
    );
  });

  it("does not keep a nested document thought pending after the turn is idle", () => {
    const blocks = buildChatActivityBlocks(
      [
        toolPart("search_documents", "output-available"),
        {
          type: "reasoning",
          text: "Checking the protocol appendix.",
          state: "streaming",
        },
      ] as never,
      undefined,
      { streaming: false }
    );

    expect(blocks).toHaveLength(1);
    if (blocks[0]?.kind !== "activity") return;
    expect(blocks[0].node.pending).toBe(false);
    expect(blocks[0].node.children).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "thought",
          text: "Checking the protocol appendix.",
          pending: false,
        }),
      ])
    );
  });

  it("updates one Read chip as more pages of the same PDF stream in", () => {
    const blocks = buildChatActivityBlocks(
      [
        toolPart(
          "read_document_page",
          "output-available",
          { pageNumber: 33, attachmentId: "att_prqr" },
          { page: { filename: "PRQR-25-PR-005 Report.pdf", pageNumber: 33 } }
        ),
        { type: "step-start" },
        { type: "text", text: "   " },
        { type: "reasoning", text: "", state: "done" },
        {
          type: "reasoning",
          text: "Reviewing calibration records on the next page.",
          state: "done",
        },
        toolPart(
          "read_document_page",
          "output-available",
          { pageNumber: 34, attachmentId: "att_prqr" },
          { page: { filename: "PRQR-25-PR-005 Report.pdf", pageNumber: 34 } }
        ),
        { type: "step-start" },
        toolPart(
          "read_document_page",
          "input-available",
          { pageNumber: 35, attachmentId: "att_prqr" }
        ),
      ] as never,
      new Map([["att_prqr", "PRQR-25-PR-005 Report.pdf"]])
    );

    expect(blocks).toHaveLength(1);
    if (blocks[0]?.kind !== "activity") return;
    expect(blocks[0].node.kind).toBe("documents");
    expect(blocks[0].node.pending).toBe(true);
    expect(blocks[0].node.label).toBe(
      "Reading PRQR-25-PR-005 Report.pdf · pages 33–35…"
    );
    expect(blocks[0].node.expandable).toBe(true);
    const pageReads = blocks[0].node.children.filter(
      (child) => child.kind === "detail"
    );
    expect(pageReads).toHaveLength(1);
    expect(pageReads[0]).toEqual(
      expect.objectContaining({
        label: "Reading PRQR-25-PR-005 Report.pdf · pages 33–35…",
      })
    );
  });

  it("keeps a separate Read chip when a later page is a different PDF", () => {
    const blocks = buildChatActivityBlocks([
      toolPart(
        "read_document_page",
        "output-available",
        { pageNumber: 1, attachmentId: "att_a" },
        { page: { filename: "Protocol.pdf", pageNumber: 1 } }
      ),
      toolPart(
        "read_document_page",
        "output-available",
        { pageNumber: 2, attachmentId: "att_b" },
        { page: { filename: "COA.pdf", pageNumber: 2 } }
      ),
    ] as never);

    expect(blocks).toHaveLength(1);
    if (blocks[0]?.kind !== "activity") return;
    expect(blocks[0].node.label).toBe("Read Protocol.pdf and COA.pdf");
    expect(
      blocks[0].node.children.filter((child) => child.kind === "detail")
    ).toEqual([
      expect.objectContaining({ label: "Read Protocol.pdf · page 1" }),
      expect.objectContaining({ label: "Read COA.pdf · page 2" }),
    ]);
  });

  it("shows a standalone thought line outside document groups", () => {
    const blocks = buildChatActivityBlocks([
      { type: "reasoning", text: "Planning the next edit.", state: "done" },
      toolPart("propose_edit", "output-available", { section: "define" }, { status: "applied" }),
    ] as never);

    expect(blocks).toHaveLength(2);
    expect(blocks[0]?.kind).toBe("activity");
    if (blocks[0]?.kind !== "activity") return;
    expect(blocks[0].node.kind).toBe("thought");
    expect(blocks[0].node.label).toBe("Thought");
    expect(blocks[0].node.thoughtText).toBe("Planning the next edit.");
    expect(blocks[0].node.children).toEqual([]);
  });

  it("labels a streaming thought as Thinking even before any text arrives", () => {
    const blocks = buildChatActivityBlocks([
      { type: "reasoning", text: "", state: "streaming" },
    ] as never);

    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.kind).toBe("activity");
    if (blocks[0]?.kind !== "activity") return;
    expect(blocks[0].node.kind).toBe("thought");
    expect(blocks[0].node.label).toBe("Thinking…");
    expect(blocks[0].node.pending).toBe(true);
    expect(blocks[0].node.thoughtText).toBe("");
  });

  it("stops a leftover streaming thought when the turn is idle", () => {
    const blocks = buildChatActivityBlocks(
      [
        {
          type: "reasoning",
          text: "Clarifying URS-65 from the specification.",
          state: "streaming",
        },
      ] as never,
      undefined,
      { streaming: false }
    );

    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.kind).toBe("activity");
    if (blocks[0]?.kind !== "activity") return;
    expect(blocks[0].node.kind).toBe("thought");
    expect(blocks[0].node.label).toBe("Thought");
    expect(blocks[0].node.pending).toBe(false);
  });

  it("settles a streaming thought once later output has arrived", () => {
    const blocks = buildChatActivityBlocks([
      {
        type: "reasoning",
        text: "Clarifying URS-65.",
        state: "streaming",
      },
      toolPart(
        "edit_table",
        "output-available",
        { section: "qsr_rtm" },
        { status: "proposed", section: "qsr_rtm", targetField: "rtmTable" }
      ),
    ] as never);

    expect(blocks[0]?.kind).toBe("activity");
    if (blocks[0]?.kind !== "activity") return;
    expect(blocks[0].node.kind).toBe("thought");
    expect(blocks[0].node.pending).toBe(false);
    expect(blocks[0].node.label).toBe("Thought");
  });

  it("shows user-friendly labels for retryable edit statuses instead of 'Edit attempted'", () => {
    const blocks = buildChatActivityBlocks([
      toolPart(
        "edit_table",
        "output-available",
        { section: "test_results" },
        { status: "not_found", hint: "Could not locate table index 2." }
      ),
      toolPart(
        "edit_table",
        "output-available",
        { section: "test_results" },
        { status: "ambiguous", hint: "Multiple tables matched." }
      ),
    ] as never);

    expect(blocks).toHaveLength(2);
    expect(blocks[0]?.kind).toBe("activity");
    if (blocks[0]?.kind !== "activity") return;
    expect(blocks[0].node.label).toBe("Text not found, trying again");
    expect(blocks[0].node.tone).toBe("muted");
    expect(blocks[0].node.expandable).toBe(true);
    expect(blocks[0].node.children[0]).toEqual(
      expect.objectContaining({
        kind: "detail",
        label: "Could not locate the exact text; retrying with adjusted search.",
      })
    );

    expect(blocks[1]?.kind).toBe("activity");
    if (blocks[1]?.kind !== "activity") return;
    expect(blocks[1].node.label).toBe("Multiple matches found, adjusting");
    expect(blocks[1].node.tone).toBe("muted");
  });

  it("shows muted tone for unsupported_facts bounce", () => {
    const blocks = buildChatActivityBlocks([
      toolPart(
        "edit_table",
        "output-available",
        { section: "qsr_rtm" },
        {
          status: "unsupported_facts",
          keepSearchOpen: true,
          message: "Call read_section then retry.",
        }
      ),
    ] as never);

    expect(blocks).toHaveLength(1);
    if (blocks[0]?.kind !== "activity") return;
    expect(blocks[0].node.label).toBe("Checking sources before saving");
    expect(blocks[0].node.tone).toBe("muted");
    expect(blocks[0].node.children[0]).toEqual(
      expect.objectContaining({
        label: "Looking up cited sources to verify facts.",
      })
    );
  });

  it("shows muted tone for section_changed bounce", () => {
    const blocks = buildChatActivityBlocks([
      toolPart(
        "propose_edit",
        "output-available",
        { section: "measure" },
        { status: "section_changed", message: "Call read_section and retry." }
      ),
    ] as never);

    expect(blocks).toHaveLength(1);
    if (blocks[0]?.kind !== "activity") return;
    expect(blocks[0].node.label).toBe("Section changed, re-reading");
    expect(blocks[0].node.tone).toBe("muted");
  });

  it("shows muted tone for overclaim bounce", () => {
    const blocks = buildChatActivityBlocks([
      toolPart(
        "draft_field",
        "output-available",
        { section: "analyze" },
        {
          status: "overclaim",
          message: "Remove permanence claims and retry.",
          overclaims: [{ phrase: "permanently fixed", kind: "permanence" }],
        }
      ),
    ] as never);

    expect(blocks).toHaveLength(1);
    if (blocks[0]?.kind !== "activity") return;
    expect(blocks[0].node.label).toBe("Rewriting a claim");
    expect(blocks[0].node.tone).toBe("muted");
  });

  it("shows warn tone for invalid_field errors", () => {
    const blocks = buildChatActivityBlocks([
      toolPart(
        "edit_table",
        "output-available",
        { section: "measure" },
        { status: "invalid_field", message: "narrative is not editable." }
      ),
    ] as never);

    expect(blocks).toHaveLength(1);
    if (blocks[0]?.kind !== "activity") return;
    expect(blocks[0].node.label).toBe("Invalid field specified");
    expect(blocks[0].node.tone).toBe("warn");
  });

  it("falls back to Edit attempted for unknown statuses", () => {
    const blocks = buildChatActivityBlocks([
      toolPart(
        "edit_table",
        "output-available",
        { section: "measure" },
        { status: "some_new_unknown_status", hint: "Something unexpected." }
      ),
    ] as never);

    expect(blocks).toHaveLength(1);
    if (blocks[0]?.kind !== "activity") return;
    expect(blocks[0].node.label).toBe("Edit attempted");
    expect(blocks[0].node.tone).toBe("warn");
    expect(blocks[0].node.expandable).toBe(true);
  });

  it("groups consecutive section reads", () => {
    const blocks = buildChatActivityBlocks([
      toolPart("read_section", "output-available", { section: "define" }),
      toolPart("read_section", "output-available", { section: "measure" }),
    ] as never);

    expect(blocks).toHaveLength(1);
    if (blocks[0]?.kind !== "activity") return;
    expect(blocks[0].node.label).toBe("Read 2 sections");
    expect(blocks[0].node.children).toHaveLength(2);
  });

  it("names a proposed cover-identity write from the output label", () => {
    const blocks = buildChatActivityBlocks([
      toolPart(
        "draft_identity",
        "output-available",
        { fields: [{ key: "equipmentName", value: "Glass Lined Reactor" }] },
        {
          status: "proposed",
          section: "identity",
          label: "Cover identity",
          complete: false,
        }
      ),
    ] as never);

    expect(blocks).toHaveLength(1);
    if (blocks[0]?.kind !== "activity") return;
    expect(blocks[0].node.label).toBe(
      "Proposed edit to Cover identity — review it in the document"
    );
  });

  it("names drafted sections without targetField keys", () => {
    const blocks = buildChatActivityBlocks([
      toolPart(
        "draft_field",
        "output-available",
        { section: "purpose", targetField: "narrative" },
        { status: "drafted", section: "purpose", targetField: "narrative" }
      ),
      toolPart(
        "edit_table",
        "output-available",
        { section: "requirements_verified", targetField: "hardwareTable" },
        { status: "applied", section: "requirements_verified", targetField: "hardwareTable" }
      ),
    ] as never);

    const labels = blocks.flatMap((block) =>
      block.kind === "activity" ? [block.node.label] : []
    );
    expect(labels).toEqual([
      "Drafted Purpose — review in the document",
      "Applied to Requirements Verified",
    ]);
  });

  it("keeps document review as its own block", () => {
    const blocks = buildChatActivityBlocks([
      toolPart("start_document_review", "output-available", undefined, {
        status: "started",
        totalPages: 12,
      }),
    ] as never);

    expect(blocks[0]?.kind).toBe("document-review");
  });

  it("keeps start and continue as one review chip across thinking pauses", () => {
    const blocks = buildChatActivityBlocks([
      toolPart("start_document_review", "output-available", undefined, {
        status: "started",
        totalPages: 12,
      }),
      { type: "reasoning", text: "Walking remaining pages.", state: "done" },
      toolPart("continue_document_review", "output-available", undefined, {
        status: "in_progress",
        totalPages: 12,
        reviewedPages: 8,
      }),
      { type: "reasoning", text: "Still extracting.", state: "done" },
      toolPart("continue_document_review", "output-available", undefined, {
        status: "ready_to_finish",
        totalPages: 12,
        reviewedPages: 12,
      }),
    ] as never);

    const reviewBlocks = blocks.filter((block) => block.kind === "document-review");
    expect(reviewBlocks).toHaveLength(1);
    expect(blocks.some((block) => block.kind === "activity")).toBe(false);
  });

  it("expands a complete review to the full filename and page count", () => {
    const node = documentReviewActivityNode([
      {
        toolName: "start_document_review",
        state: "output-available",
        output: {
          status: "started",
          totalPages: 12,
          documents: [
            {
              attachmentId: "urs",
              filename: "User Requirement Specification.PDF",
              pageCount: 12,
            },
          ],
        },
      },
      {
        toolName: "finish_document_review",
        state: "output-available",
        output: {
          status: "complete",
          totalPages: 12,
          reviewedPages: 12,
          findingCount: 4,
        },
      },
    ]);
    expect(node?.label).toBe(
      "Complete: reviewed 12/12 pages in User Requirement Specification.PDF"
    );
    expect(node?.expandable).toBe(true);
    expect(node?.wrapLabel).toBe(true);
    expect(node?.children).toEqual([
      expect.objectContaining({
        kind: "detail",
        label: "User Requirement Specification.PDF · 12 pages",
      }),
      expect.objectContaining({
        kind: "detail",
        label: "4 relevant findings",
      }),
    ]);
  });

  it("does not split a review chip when list_attachments runs mid-walk", () => {
    const blocks = buildChatActivityBlocks([
      toolPart("start_document_review", "output-available", undefined, {
        status: "started",
        totalPages: 12,
        documents: [
          {
            filename: "User Requirement Specification.pdf",
            attachmentId: "urs",
          },
        ],
      }),
      toolPart("list_attachments", "output-available", undefined, {
        count: 5,
      }),
      toolPart("continue_document_review", "output-available", undefined, {
        status: "ready_to_finish",
        totalPages: 12,
        reviewedPages: 12,
      }),
      toolPart("finish_document_review", "output-available", undefined, {
        status: "complete",
        totalPages: 12,
        reviewedPages: 12,
        documents: [
          {
            filename: "User Requirement Specification.pdf",
            attachmentId: "urs",
          },
        ],
      }),
    ] as never);

    const reviewBlocks = blocks.filter((block) => block.kind === "document-review");
    expect(reviewBlocks).toHaveLength(1);
    const listed = blocks.filter((block) => block.kind === "activity");
    expect(listed.length).toBeGreaterThanOrEqual(1);
  });

  it("does not show a fatal error chip for a remapped unavailable tool", () => {
    const blocks = buildChatActivityBlocks([
      toolPart(
        "unsupported_tool",
        "output-available",
        { requestedTool: "edit_table" },
        {
          status: "unavailable",
          requestedTool: "edit_table",
          hint: "edit_table is not available this turn.",
        }
      ),
    ] as never);

    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.kind).toBe("activity");
    if (blocks[0]?.kind !== "activity") return;
    expect(blocks[0].node.label).toBe("edit_table isn't available this step");
    expect(blocks[0].node.tone).toBe("muted");
    expect(blocks[0].node.children[0]).toEqual(
      expect.objectContaining({
        kind: "detail",
        label: "edit_table is not available this turn.",
      })
    );
  });
});

describe("readChatToolPart", () => {
  it("parses tool parts from ui messages", () => {
    expect(
      readChatToolPart({
        type: "tool-search_documents",
        state: "input-available",
        toolCallId: "call_1",
      } as never)
    ).toEqual(
      expect.objectContaining({
        toolName: "search_documents",
        state: "input-available",
      })
    );
  });

  it("lists attachments as a catalog walk, not a search", () => {
    const pending = buildChatActivityBlocks([
      toolPart("list_attachments", "input-available"),
    ] as never);
    expect(pending).toHaveLength(1);
    if (pending[0]?.kind !== "activity") return;
    expect(pending[0].node.label).toBe("Listing attachments…");
    expect(pending[0].node.children[0]).toEqual(
      expect.objectContaining({ label: "Listing attachments…" })
    );

    const done = buildChatActivityBlocks([
      toolPart("list_attachments", "output-available", undefined, {
        total: 45,
        files: [
          { filename: "a.pdf" },
          { filename: "b.pdf" },
          { filename: "c.pdf" },
        ],
      }),
    ] as never);
    expect(done).toHaveLength(1);
    if (done[0]?.kind !== "activity") return;
    expect(done[0].node.label).toBe("Listed attachments");
    expect(done[0].node.children[0]).toEqual(
      expect.objectContaining({ label: "Listed attachments" })
    );
  });

  it("names list_suggestions while pending and after counts land", () => {
    const pending = buildChatActivityBlocks([
      toolPart("list_suggestions", "input-available", { status: "all" }),
    ] as never);
    expect(pending).toHaveLength(1);
    if (pending[0]?.kind !== "activity") return;
    expect(pending[0].node.label).toBe("Checking suggestions…");

    const done = buildChatActivityBlocks([
      toolPart("list_suggestions", "output-available", { status: "all" }, {
        counts: { open: 2, resolved: 1, dismissed: 0 },
        suggestions: [],
      }),
    ] as never);
    expect(done).toHaveLength(1);
    if (done[0]?.kind !== "activity") return;
    expect(done[0].node.label).toBe("Checked suggestions (2 open)");
  });

  it("names calculate while pending and after results land", () => {
    const pending = buildChatActivityBlocks([
      toolPart("calculate", "input-available", {
        expressions: ["30.96 * 3"],
      }),
    ] as never);
    expect(pending).toHaveLength(1);
    if (pending[0]?.kind !== "activity") return;
    expect(pending[0].node.label).toBe("Calculating…");

    const done = buildChatActivityBlocks([
      toolPart(
        "calculate",
        "output-available",
        { expressions: ["30.96 * 3", "30.96 * 0.2 * 6"] },
        {
          status: "ok",
          results: [
            { ok: true, display: "92.88" },
            { ok: true, display: "37.152" },
          ],
        }
      ),
    ] as never);
    expect(done).toHaveLength(1);
    if (done[0]?.kind !== "activity") return;
    expect(done[0].node.label).toBe("Calculated 2 values");
  });
});
