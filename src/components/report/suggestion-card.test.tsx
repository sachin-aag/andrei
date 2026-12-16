// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  SuggestionCardFace,
  SuggestionQueueBridgeCard,
  suggestionQueueBridgeCopy,
  type FrozenCard,
} from "@/components/report/suggestion-card";
import type { CommentRecord } from "@/types/report";

const openDocumentMock = vi.hoisted(() => vi.fn());

vi.mock("@/providers/report-attachments-provider", () => ({
  useReportAttachments: () => ({
    attachments: [{ id: "att-protocol", filename: "protocol.pdf" }],
    openDocument: openDocumentMock,
  }),
}));

const comment: CommentRecord = {
  id: "c1",
  reportId: "r1",
  parentId: null,
  sectionId: "sec",
  section: "define",
  authorId: "ai",
  content: "{}",
  anchorText: "a deviation was observed",
  contentPath: "narrative",
  fromPos: 0,
  toPos: 1,
  status: "open",
  kind: "ai_fix",
  source: "app",
  externalAuthorName: null,
  externalAuthorInitials: null,
  externalCommentId: null,
  externalCreatedAt: null,
  locked: false,
  evaluationId: null,
  createdAt: "2026-01-01T00:00:00Z",
};

const locatable = {
  locateStatus: "locatable" as const,
  documentChanged: false,
  canApply: true,
  canPreview: true,
};

function renderFixCard(card: FrozenCard) {
  return render(
    <SuggestionCardFace
      card={card}
      phase="steady"
      showActions
      pending={false}
      validation={locatable}
      queueStaleHint={null}
      canResolve
      onAccept={() => {}}
      onDismiss={() => {}}
    />
  );
}

describe("SuggestionCardFace", () => {
  it("shows the change summary without duplicating insert or delete text", () => {
    const deleteText = "a deviation was observed during testing";
    const insertText = " on filling line FL-02";
    renderFixCard({
      kind: "fix",
      comment,
      linkedEval: {
        id: "e1",
        reportId: "r1",
        sectionId: "sec",
        section: "define",
        criterionKey: "define_equipment",
        criterionLabel: "Equipment is identified",
        status: "partially_met",
        reasoning: "The narrative never names the filling line.",
        bypassed: false,
        evaluatedContentHash: "x",
        updatedAt: "",
      },
      queueIndex: 1,
      queueTotal: 2,
      payload: {
        deleteText,
        insertText,
        reasoning: "Name the filling line in Define.",
      },
    });

    expect(screen.getByTestId("suggestion-change-summary")).toHaveTextContent(
      "Name the filling line in Define."
    );
    expect(
      screen.queryByText("The narrative never names the filling line.")
    ).not.toBeInTheDocument();
    expect(screen.queryByText(deleteText)).not.toBeInTheDocument();
    expect(screen.queryByText(insertText)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /apply/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /dismiss/i })).toBeInTheDocument();
  });

  it("keeps Apply and Dismiss on one non-wrapping row", () => {
    renderFixCard({
      kind: "fix",
      comment,
      linkedEval: undefined,
      queueIndex: 1,
      queueTotal: 1,
      payload: {
        deleteText: "",
        insertText: "ignored insert",
        reasoning: "Clarify the batch number.",
      },
    });

    const row = screen.getByTestId("suggestion-action-row");
    expect(row.className).toContain("flex-nowrap");
    expect(row.className).not.toContain("flex-wrap");
  });

  it("shows Traceability counts from claim provenance", () => {
    renderFixCard({
      kind: "fix",
      comment,
      linkedEval: undefined,
      queueIndex: 1,
      queueTotal: 1,
      payload: {
        deleteText: "",
        insertText: "E/PR/070",
        reasoning: "Name the filling machine.",
        claimProvenance: {
          policy: "flag",
          claims: [
            {
              text: "E/PR/070",
              kind: "identifier",
              status: "verified",
            },
            {
              text: "MF-25-VIAL-01",
              kind: "identifier",
              status: "unsourced",
            },
          ],
        },
      },
    });

    expect(screen.getByTestId("suggestion-traceability-verified")).toHaveTextContent(
      "1 value verified"
    );
    expect(screen.getByTestId("suggestion-traceability-unsourced")).toHaveTextContent(
      "1 value could not be verified"
    );
    expect(
      screen.queryByTestId("suggestion-traceability-computed")
    ).toBeNull();
  });

  it("names the analysis behind a computed value", () => {
    // A derived number is verified but not off a page; the reader has to be
    // able to check the derivation, not just the paper.
    renderFixCard({
      kind: "fix",
      comment,
      linkedEval: undefined,
      queueIndex: 1,
      queueTotal: 1,
      payload: {
        deleteText: "",
        insertText: "out of band for 7 minutes",
        reasoning: "State the excursion duration.",
        claimProvenance: {
          policy: "block",
          claims: [
            {
              text: "7 minutes",
              kind: "duration",
              status: "verified",
              analysis: {
                analysisId: "an-1",
                title: "VAC1 over time",
                pages: [{ filename: "trend.pdf", page: 12 }],
              },
            },
          ],
        },
      },
    });

    expect(
      screen.getByTestId("suggestion-traceability-computed")
    ).toHaveTextContent("Computed by VAC1 over time");
  });

  it("names the calculate expression behind a product", () => {
    renderFixCard({
      kind: "fix",
      comment,
      linkedEval: undefined,
      queueIndex: 1,
      queueTotal: 1,
      payload: {
        deleteText: "",
        insertText: "92.88 L",
        reasoning: "Evaluate rinse volume RF.",
        claimProvenance: {
          policy: "block",
          claims: [
            {
              text: "92.88 L",
              kind: "number",
              status: "verified",
              calculation: { expression: "30.96 * 3" },
            },
          ],
        },
      },
    });

    expect(
      screen.getByTestId("suggestion-traceability-computed")
    ).toHaveTextContent("Computed by calculate (30.96 * 3)");
  });

  it("shows auto-corrected page references with expandable details", async () => {
    const user = userEvent.setup();
    renderFixCard({
      kind: "fix",
      comment,
      linkedEval: undefined,
      queueIndex: 1,
      queueTotal: 1,
      payload: {
        deleteText: "",
        insertText: "E/PR/070 on 15 Jan 2026",
        reasoning: "Add the equipment ID and date.",
        claimProvenance: {
          policy: "block",
          claims: [
            {
              text: "E/PR/070",
              kind: "identifier",
              status: "citation_moved",
              cited: { filename: "protocol.pdf", page: 2 },
              source: { filename: "protocol.pdf", page: 5, attachmentId: "att-1" },
            },
            {
              text: "15 Jan 2026",
              kind: "date",
              status: "citation_moved",
              cited: { filename: "report.pdf", page: 1 },
              source: { filename: "report.pdf", page: 3, attachmentId: "att-2" },
            },
            {
              text: "MF-25",
              kind: "identifier",
              status: "verified",
            },
          ],
        },
      },
    });

    expect(screen.getByTestId("suggestion-traceability-corrected")).toHaveTextContent(
      "2 page references auto-corrected"
    );
    expect(screen.queryByTestId("suggestion-traceability-corrected-list")).not.toBeInTheDocument();

    await user.click(screen.getByTestId("suggestion-traceability-corrected-toggle"));

    const list = screen.getByTestId("suggestion-traceability-corrected-list");
    expect(list).toBeInTheDocument();
    expect(list).toHaveTextContent("E/PR/070");
    expect(list).toHaveTextContent("protocol.pdf, p. 2 → protocol.pdf, p. 5");
    expect(list).toHaveTextContent("15 Jan 2026");
    expect(list).toHaveTextContent("report.pdf, p. 1 → report.pdf, p. 3");
  });

  it("uses singular form for single auto-corrected reference", () => {
    renderFixCard({
      kind: "fix",
      comment,
      linkedEval: undefined,
      queueIndex: 1,
      queueTotal: 1,
      payload: {
        deleteText: "",
        insertText: "E/PR/070",
        reasoning: "Add equipment ID.",
        claimProvenance: {
          policy: "block",
          claims: [
            {
              text: "E/PR/070",
              kind: "identifier",
              status: "citation_moved",
              cited: { filename: "protocol.pdf", page: 2 },
              source: { filename: "protocol.pdf", page: 5, attachmentId: "att-1" },
            },
          ],
        },
      },
    });

    expect(screen.getByTestId("suggestion-traceability-corrected")).toHaveTextContent(
      "1 page reference auto-corrected"
    );
  });

  it("uses plural form for multiple verified values", () => {
    renderFixCard({
      kind: "fix",
      comment,
      linkedEval: undefined,
      queueIndex: 1,
      queueTotal: 1,
      payload: {
        deleteText: "",
        insertText: "E/PR/070 and MF-25",
        reasoning: "Add equipment IDs.",
        claimProvenance: {
          policy: "flag",
          claims: [
            {
              text: "E/PR/070",
              kind: "identifier",
              status: "verified",
            },
            {
              text: "MF-25",
              kind: "identifier",
              status: "verified",
            },
          ],
        },
      },
    });

    expect(screen.getByTestId("suggestion-traceability-verified")).toHaveTextContent(
      "2 values verified"
    );
  });

  it("displays all three traceability statuses together", () => {
    renderFixCard({
      kind: "fix",
      comment,
      linkedEval: undefined,
      queueIndex: 1,
      queueTotal: 1,
      payload: {
        deleteText: "",
        insertText: "E/PR/070 on 15 Jan 2026 with batch MF-25-VIAL-01",
        reasoning: "Add equipment details.",
        claimProvenance: {
          policy: "flag",
          claims: [
            {
              text: "E/PR/070",
              kind: "identifier",
              status: "verified",
            },
            {
              text: "15 Jan 2026",
              kind: "date",
              status: "citation_moved",
              cited: { filename: "report.pdf", page: 1 },
              source: { filename: "report.pdf", page: 3, attachmentId: "att-1" },
            },
            {
              text: "MF-25-VIAL-01",
              kind: "identifier",
              status: "unsourced",
            },
          ],
        },
      },
    });

    expect(screen.getByTestId("suggestion-traceability-verified")).toHaveTextContent(
      "1 value verified"
    );
    expect(screen.getByTestId("suggestion-traceability-unsourced")).toHaveTextContent(
      "1 value could not be verified"
    );
    expect(screen.getByTestId("suggestion-traceability-corrected")).toHaveTextContent(
      "1 page reference auto-corrected"
    );
  });

  it("summarizes a table edit without listing cell text", () => {
    renderFixCard({
      kind: "fix",
      comment,
      linkedEval: undefined,
      queueIndex: 1,
      queueTotal: 1,
      payload: {
        deleteText: "",
        insertText: "",
        reasoning: "Fill the assay result.",
        tableOperation: {
          kind: "edit_cells",
          tableIndex: 0,
          cells: [
            {
              row: 1,
              col: 2,
              expectedText: "pending",
              insertText: "98.4% w/w",
            },
          ],
        },
      },
    });

    expect(screen.getByText("Update 1 table cell")).toBeInTheDocument();
    expect(screen.getByTestId("suggestion-change-summary")).toHaveTextContent(
      "Fill the assay result."
    );
    expect(screen.queryByText(/98\.4% w\/w/)).not.toBeInTheDocument();
    expect(screen.queryByText(/pending/)).not.toBeInTheDocument();
  });

  it("does not dump a redraft body into the gutter card", () => {
    renderFixCard({
      kind: "redraft",
      comment: { ...comment, kind: "ai_redraft", contentPath: "narrative" },
      linkedEval: undefined,
      queueIndex: 1,
      queueTotal: 1,
      redraft: {
        markdown: "On 01 Jan 2026 the filling line FL-02 failed the in-process check.",
        reasoning: "Rewrite Define with the missing equipment and date.",
      },
    });

    expect(screen.getByText(/Replaces the entire field/)).toBeInTheDocument();
    expect(screen.getByTestId("suggestion-change-summary")).toHaveTextContent(
      "Rewrite Define with the missing equipment and date."
    );
    expect(
      screen.queryByText(/filling line FL-02 failed the in-process check/)
    ).not.toBeInTheDocument();
  });

  it("opens the cited attachment tab from Sources", async () => {
    openDocumentMock.mockClear();
    renderFixCard({
      kind: "fix",
      comment,
      linkedEval: undefined,
      queueIndex: 1,
      queueTotal: 1,
      payload: {
        deleteText: "",
        insertText: "ignored",
        reasoning: "Cite the protocol.",
        evidenceSources: [
          {
            citationId: "cite-1",
            attachmentId: "att-protocol",
            filename: "protocol.pdf",
            pageNumber: 3,
            chunkId: "chunk-1",
            sourceKind: "attachment",
            quote: "batch 12",
            ingestRunId: "run-1",
          },
        ],
      },
    });

    await userEvent.click(screen.getByTestId("citation-link"));
    expect(openDocumentMock).toHaveBeenCalledWith("att-protocol", 3);
  });
});

describe("SuggestionQueueBridgeCard", () => {
  it("offers Go to next and Dismiss", () => {
    render(
      <SuggestionQueueBridgeCard
        remainingTotal={2}
        pending={false}
        onGo={() => {}}
        onDismiss={() => {}}
      />
    );

    expect(screen.getByRole("button", { name: /go to next/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /dismiss/i })).toBeInTheDocument();
  });

  it("calls onGo or onDismiss, and not the other", async () => {
    const user = userEvent.setup();
    const onGo = vi.fn();
    const onDismiss = vi.fn();

    const { rerender } = render(
      <SuggestionQueueBridgeCard
        remainingTotal={1}
        pending={false}
        onGo={onGo}
        onDismiss={onDismiss}
      />
    );

    await user.click(screen.getByRole("button", { name: /go to next/i }));
    expect(onGo).toHaveBeenCalledTimes(1);
    expect(onDismiss).not.toHaveBeenCalled();

    rerender(
      <SuggestionQueueBridgeCard
        remainingTotal={1}
        pending={false}
        onGo={onGo}
        onDismiss={onDismiss}
      />
    );

    await user.click(screen.getByRole("button", { name: /dismiss/i }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onGo).toHaveBeenCalledTimes(1);
  });

  it("names the other section when the next card is not in this one", () => {
    render(
      <SuggestionQueueBridgeCard
        remainingTotal={2}
        nextSectionLabel="Measure"
        pending={false}
        onGo={() => {}}
        onDismiss={() => {}}
      />
    );

    expect(
      screen.getByText("2 suggestions remaining — next is in Measure.")
    ).toBeInTheDocument();
  });

  it("disables both actions while the jump is in flight", () => {
    render(
      <SuggestionQueueBridgeCard
        remainingTotal={3}
        pending
        onGo={() => {}}
        onDismiss={() => {}}
      />
    );

    expect(screen.getByRole("button", { name: /go to next/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /dismiss/i })).toBeDisabled();
  });
});

describe("suggestionQueueBridgeCopy", () => {
  it("describes a same-section remainder", () => {
    expect(suggestionQueueBridgeCopy(1, null)).toBe(
      "1 suggestion remaining farther in this section."
    );
  });

  it("describes a remainder in another section", () => {
    expect(suggestionQueueBridgeCopy(1, "Measure")).toBe(
      "1 suggestion remaining in Measure."
    );
  });
});
