import { describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({ db: {} }));

import {
  applyProducerToCaptureItem,
  applyProducersFromTurns,
  isNonUserDismissal,
  planOutcomeCapture,
  planSectionSaveCaptures,
  planTurnCaptures,
  sectionSaveCaptureFingerprint,
  titlePageDatesFromMetadata,
} from "./capture";
import { shouldRecordSuggestionDecision } from "./record-decision";
import {
  ELR_DATE_SELECTION_DATASET,
  ELR_PROSE_CLAIMS_DATASET,
  elrDatasetNameForTenant,
} from "./types";

const tablePart = (suggestionId: string) => ({
  type: "tool-edit_table",
  state: "output-available",
  output: {
    status: "proposed",
    suggestionId,
    section: "elr_qualification",
    targetField: "table",
    summary: "PQ dates",
  },
});

const definePart = (suggestionId: string) => ({
  type: "tool-draft_field",
  state: "output-available",
  output: {
    status: "drafted",
    suggestionId,
    section: "define",
    targetField: "narrative",
    summary: "problem statement",
  },
});

describe("planTurnCaptures", () => {
  it("skips turns with no drafts", () => {
    expect(
      planTurnCaptures({
        documentType: "equipment_lifecycle_report",
        reportId: "r1",
        sessionId: "s1",
        userRequest: "what is PQ?",
        parts: [{ type: "text", text: "looking it up" }],
        comments: [],
        sections: {},
      })
    ).toEqual([]);
  });

  it("captures investigation drafts into the tenant prose dataset", () => {
    const items = planTurnCaptures(
      {
        documentType: "investigation_report",
        reportId: "r1",
        sessionId: "s1",
        userRequest: "draft Define",
        parts: [definePart("sug-define")],
        tenant: "demo",
        comments: [
          {
            id: "sug-define",
            section: "define",
            contentPath: "narrative",
            content: JSON.stringify({
              insertText: "The batch failed in-process control.",
            }),
            status: "open",
            kind: "ai_fix",
          },
        ],
        sections: {},
      },
      { sampleRate: 1 }
    );
    expect(items).toHaveLength(1);
    expect(items[0]?.datasetName).toBe(
      elrDatasetNameForTenant(ELR_PROSE_CLAIMS_DATASET, "demo")
    );
    expect(items[0]?.metadata.documentType).toBe("investigation_report");
    expect(items[0]?.metadata.section).toBe("define");
    expect(items[0]?.metadata.captureReason).toBe("sampled");
    expect(items[0]?.metadata.tenant).toBe("demo");
  });

  it("samples a date-bearing table draft into elr-date-selection-mj", () => {
    const items = planTurnCaptures(
      {
        documentType: "equipment_lifecycle_report",
        reportId: "r1",
        documentNo: "ELR-25-PR-001",
        reportMetadata: { lastPrqDate: "23/07/25" },
        sessionId: "s1",
        traceId: "trace-1",
        userRequest: "fill the PQ row",
        parts: [tablePart("sug-always")],
        tenant: "mj",
        comments: [
          {
            id: "sug-always",
            section: "elr_qualification",
            contentPath: "table",
            content: JSON.stringify({
              insertText: "",
              tableOperation: {
                kind: "edit_cells",
                tableIndex: 0,
                cells: [{ row: 1, col: 4, insertText: "29/06/24" }],
              },
            }),
            status: "open",
            kind: "ai_fix",
          },
        ],
        sections: {},
      },
      { sampleRate: 1 }
    );
    expect(items).toHaveLength(1);
    expect(items[0]?.datasetName).toBe(
      elrDatasetNameForTenant(ELR_DATE_SELECTION_DATASET, "mj")
    );
    expect(items[0]?.metadata.slice).toBe(ELR_DATE_SELECTION_DATASET);
    expect(items[0]?.metadata.tenant).toBe("mj");
    expect(items[0]?.metadata.captureReason).toBe("sampled");
    expect(items[0]?.metadata.decision).toBe("sampled");
    expect(items[0]?.metadata.documentType).toBe("equipment_lifecycle_report");
    expect(items[0]?.metadata.section).toBe("elr_qualification");
    expect(items[0]?.metadata.targetField).toBe("table");
    expect(items[0]?.metadata.suggestionKind).toBe("ai_fix");
    expect(items[0]?.metadata.capturedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(items[0]?.metadata.reviewStatus).toBe("unreviewed");
    expect(items[0]?.input.titlePageDates.lastPrqDate).toBe("23/07/25");
    expect(items[0]?.metadata.modelOutput).toContain("29/06/24");
  });

  it("captures an earlier draft when the live field no longer contains it", () => {
    const items = planTurnCaptures(
      {
        documentType: "equipment_lifecycle_report",
        reportId: "r1",
        sessionId: "s1",
        userRequest: "continue",
        parts: [{ type: "text", text: "ok" }],
        tenant: "mj",
        comments: [
          {
            id: "old-sug",
            section: "elr_calibration",
            contentPath: "narrative",
            content: JSON.stringify({
              insertText:
                "Zero product scrap was attributed to instrument calibration drift.",
            }),
            status: "open",
            kind: "ai_fix",
          },
        ],
        sections: {
          elr_calibration: {
            narrative: {
              type: "doc",
              content: [
                {
                  type: "paragraph",
                  content: [
                    {
                      type: "text",
                      text: "The six calibration records list no out-of-tolerance result.",
                    },
                  ],
                },
              ],
            },
          },
        },
      },
      { sampleRate: 0 }
    );
    expect(items).toHaveLength(1);
    expect(items[0]?.datasetName).toBe(
      elrDatasetNameForTenant(ELR_PROSE_CLAIMS_DATASET, "mj")
    );
    expect(items[0]?.metadata.slice).toBe(ELR_PROSE_CLAIMS_DATASET);
    expect(items[0]?.metadata.tenant).toBe("mj");
    expect(items[0]?.metadata.captureReason).toBe("heavily_edited");
    expect(items[0]?.metadata.decision).toBe("heavily_edited");
    expect(items[0]?.metadata.suggestionKind).toBe("ai_fix");
    expect(items[0]?.metadata.modelOutput).toContain(
      "Zero product scrap was attributed"
    );
    expect(items[0]?.metadata.editedText).toContain(
      "The six calibration records list no out-of-tolerance result."
    );
  });

  it("updates a resolved suggestion when the live field diverges after apply", () => {
    const original =
      "The batch failed in-process control during filling.";
    const edited =
      "The batch failed in-process control during filling. CAPA opened.";
    const items = planTurnCaptures(
      {
        documentType: "investigation_report",
        reportId: "r1",
        sessionId: "s1",
        userRequest: "",
        parts: [],
        tenant: "demo",
        comments: [
          {
            id: "accepted-sug",
            section: "improve",
            contentPath: "narrative",
            content: JSON.stringify({
              insertText: original,
              suggestionIntent: original,
            }),
            status: "resolved",
            kind: "ai_fix",
          },
        ],
        sections: {
          improve: {
            narrative: {
              type: "doc",
              content: [
                {
                  type: "paragraph",
                  content: [{ type: "text", text: edited }],
                },
              ],
            },
          },
        },
      },
      { sampleRate: 0 }
    );
    expect(items).toHaveLength(1);
    expect(items[0]?.metadata.captureReason).toBe("heavily_edited");
    expect(items[0]?.metadata.modelOutput).toBe(original);
    expect(items[0]?.metadata.editedText).toContain("CAPA opened");
    expect(items[0]?.metadata.editedText).not.toBe(
      items[0]?.metadata.modelOutput
    );
  });

  it("does not recapture an untouched accepted suggestion", () => {
    const original = "The batch failed in-process control during filling.";
    const items = planTurnCaptures(
      {
        documentType: "investigation_report",
        reportId: "r1",
        sessionId: "s1",
        userRequest: "",
        parts: [],
        tenant: "mj",
        comments: [
          {
            id: "accepted-sug",
            section: "improve",
            contentPath: "narrative",
            content: JSON.stringify({
              insertText: original,
              suggestionIntent: original,
            }),
            status: "resolved",
            kind: "ai_fix",
          },
        ],
        sections: {
          improve: {
            narrative: {
              type: "doc",
              content: [
                {
                  type: "paragraph",
                  content: [{ type: "text", text: original }],
                },
              ],
            },
          },
        },
      },
      { sampleRate: 0 }
    );
    expect(items).toEqual([]);
  });

  it("captures an in-place rewrite of a resolved suggestion", () => {
    const original = "The batch failed in-process control during filling.";
    const edited = "The batch failed finished-goods inspection during filling.";
    const items = planTurnCaptures(
      {
        documentType: "investigation_report",
        reportId: "r1",
        sessionId: "s1",
        userRequest: "",
        parts: [],
        tenant: "mj",
        comments: [
          {
            id: "accepted-sug",
            section: "improve",
            contentPath: "narrative",
            content: JSON.stringify({
              insertText: original,
              suggestionIntent: original,
            }),
            status: "resolved",
            kind: "ai_fix",
          },
        ],
        sections: {
          improve: {
            narrative: {
              type: "doc",
              content: [
                {
                  type: "paragraph",
                  content: [{ type: "text", text: edited }],
                },
              ],
            },
          },
        },
      },
      { sampleRate: 0 }
    );
    expect(items).toHaveLength(1);
    expect(items[0]?.metadata.captureReason).toBe("heavily_edited");
    expect(items[0]?.metadata.modelOutput).toBe(original);
    expect(items[0]?.metadata.editedText).toContain("finished-goods inspection");
  });

  it("skips dismissed comments on section save", () => {
    const items = planTurnCaptures(
      {
        documentType: "investigation_report",
        reportId: "r1",
        sessionId: "s1",
        userRequest: "",
        parts: [],
        tenant: "demo",
        comments: [
          {
            id: "dismissed-sug",
            section: "improve",
            contentPath: "narrative",
            content: JSON.stringify({
              insertText: "The batch failed in-process control during filling.",
            }),
            status: "dismissed",
            kind: "ai_fix",
          },
        ],
        sections: {
          improve: {
            narrative: {
              type: "doc",
              content: [
                {
                  type: "paragraph",
                  content: [{ type: "text", text: "Something else entirely." }],
                },
              ],
            },
          },
        },
      },
      { sampleRate: 0 }
    );
    expect(items).toEqual([]);
  });

  it("redacts PII in editedText while keeping modelOutput as the AI draft", () => {
    const original = "Notify quality on the CAPA outcome next week.";
    const items = planTurnCaptures(
      {
        documentType: "investigation_report",
        reportId: "r1",
        sessionId: "s1",
        userRequest: "",
        parts: [],
        tenant: "demo",
        comments: [
          {
            id: "accepted-sug",
            section: "improve",
            contentPath: "narrative",
            content: JSON.stringify({
              insertText: original,
              suggestionIntent: original,
            }),
            status: "resolved",
            kind: "ai_fix",
          },
        ],
        sections: {
          improve: {
            narrative: {
              type: "doc",
              content: [
                {
                  type: "paragraph",
                  content: [
                    {
                      type: "text",
                      text: `${original} Email qa@example.com.`,
                    },
                  ],
                },
              ],
            },
          },
        },
      },
      { sampleRate: 0 }
    );
    expect(items[0]?.metadata.modelOutput).toBe(original);
    expect(items[0]?.metadata.editedText).toContain("[REDACTED_EMAIL]");
    expect(items[0]?.metadata.editedText).not.toContain("qa@example.com");
  });
});

describe("planSectionSaveCaptures", () => {
  const rewritten = (text: string) => ({
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [{ type: "text", text }],
      },
    ],
  });

  it("captures only comments in the saved section", () => {
    const items = planSectionSaveCaptures({
      documentType: "investigation_report",
      reportId: "r1",
      section: "define",
      sectionContent: rewritten(
        "The filling line stopped after the in-process check failed."
      ),
      tenant: "demo",
      comments: [
        {
          id: "sug-define",
          section: "define",
          contentPath: "narrative",
          content: JSON.stringify({
            insertText:
              "Zero product scrap was attributed to instrument calibration drift.",
          }),
          status: "open",
          kind: "ai_fix",
        },
        {
          id: "sug-measure",
          section: "measure",
          contentPath: "narrative",
          content: JSON.stringify({
            insertText:
              "Zero product scrap was attributed to instrument calibration drift.",
          }),
          status: "open",
          kind: "ai_fix",
        },
      ],
    });
    expect(items).toHaveLength(1);
    expect(items[0]?.suggestionId).toBe("sug-define");
    expect(items[0]?.metadata.section).toBe("define");
  });

  it("ignores edited suggestions in other sections even when their content is present", () => {
    const items = planSectionSaveCaptures({
      documentType: "investigation_report",
      reportId: "r1",
      section: "define",
      sectionContent: rewritten("Define section is still the original draft."),
      tenant: "demo",
      comments: [
        {
          id: "sug-measure",
          section: "measure",
          contentPath: "narrative",
          content: JSON.stringify({
            insertText:
              "Zero product scrap was attributed to instrument calibration drift.",
          }),
          status: "open",
          kind: "ai_fix",
        },
      ],
    });
    expect(items).toEqual([]);
  });
});

describe("applyProducersFromTurns", () => {
  it("overlays N items from one in-memory turn list", () => {
    const planned = planSectionSaveCaptures({
      documentType: "investigation_report",
      reportId: "report-1",
      section: "improve",
      tenant: "mj",
      comments: [
        {
          id: "sug-a",
          section: "improve",
          contentPath: "narrative",
          content: JSON.stringify({
            insertText:
              "Zero product scrap was attributed to instrument calibration drift.",
          }),
          status: "open",
          kind: "ai_fix",
        },
        {
          id: "sug-b",
          section: "improve",
          contentPath: "narrative",
          content: JSON.stringify({
            insertText:
              "The investigation concluded with unbroken traceability to the batch.",
          }),
          status: "open",
          kind: "ai_fix",
        },
      ],
      sectionContent: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "The six calibration records list no out-of-tolerance result.",
              },
            ],
          },
        ],
      },
    });
    expect(planned).toHaveLength(2);

    const outputPart = (suggestionId: string) => ({
      type: "tool-draft_field",
      state: "output-available",
      output: {
        status: "drafted",
        suggestionId,
        section: "improve",
        targetField: "narrative",
      },
    });
    const enriched = applyProducersFromTurns(
      planned,
      [
        {
          id: "msg-a",
          sessionId: "chat-a",
          parts: [outputPart("sug-a")],
          metadata: {
            traceId: "trace-a",
            modelId: "gemini-3.7-flash",
            promptVersion: "chat-v100",
          },
          createdAt: new Date("2026-01-01T00:00:00.000Z"),
        },
        {
          id: "msg-b",
          sessionId: "chat-b",
          parts: [outputPart("sug-b")],
          metadata: {
            traceId: "trace-b",
            modelId: "gemini-3.7-flash",
            promptVersion: "chat-v101",
          },
          createdAt: new Date("2026-01-02T00:00:00.000Z"),
        },
      ],
      "report-1"
    );
    expect(enriched.map((item) => item.metadata.chatSessionId)).toEqual([
      "chat-a",
      "chat-b",
    ]);
    expect(enriched.map((item) => item.sourceTraceId)).toEqual([
      "trace-a",
      "trace-b",
    ]);
    expect(enriched.map((item) => item.metadata.modelId)).toEqual([
      "gemini-3.7-flash",
      "gemini-3.7-flash",
    ]);
    expect(
      sectionSaveCaptureFingerprint(planned)
    ).toBe(sectionSaveCaptureFingerprint(planned));
  });
});

describe("applyProducerToCaptureItem", () => {
  it("copies producing-turn trace, model, and chat session onto section-save items", () => {
    const planned = planTurnCaptures(
      {
        documentType: "investigation_report",
        reportId: "report-1",
        sessionId: "report-1",
        userRequest: "",
        parts: [],
        tenant: "mj",
        comments: [
          {
            id: "sug-edit",
            section: "improve",
            contentPath: "narrative",
            content: JSON.stringify({
              insertText:
                "Zero product scrap was attributed to instrument calibration drift.",
            }),
            status: "open",
            kind: "ai_fix",
          },
        ],
        sections: {
          improve: {
            narrative: {
              type: "doc",
              content: [
                {
                  type: "paragraph",
                  content: [
                    {
                      type: "text",
                      text: "The six calibration records list no out-of-tolerance result.",
                    },
                  ],
                },
              ],
            },
          },
        },
      },
      { sampleRate: 0 }
    );
    expect(planned[0]?.metadata.chatSessionId).toBe("report-1");
    expect(planned[0]?.sourceTraceId).toBeUndefined();
    expect(planned[0]?.metadata.modelId).toBeUndefined();

    const enriched = applyProducerToCaptureItem(planned[0]!, {
      traceId: "trace-chat",
      chatSessionId: "chat-session-9",
      chatMessageId: "msg-2",
      modelId: "gemini-3.7-flash",
      promptVersion: "chat-v100-elr-trace",
    });
    expect(enriched.sourceTraceId).toBe("trace-chat");
    expect(enriched.metadata.traceId).toBe("trace-chat");
    expect(enriched.metadata.chatSessionId).toBe("chat-session-9");
    expect(enriched.metadata.chatMessageId).toBe("msg-2");
    expect(enriched.metadata.modelId).toBe("gemini-3.7-flash");
    expect(enriched.metadata.promptVersion).toBe("chat-v100-elr-trace");
    expect(enriched.metadata.modelOutput).toBe(planned[0]?.metadata.modelOutput);
  });
});

describe("planOutcomeCapture", () => {
  it("always captures accept and user dismiss, not already_present", () => {
    const accepted = planOutcomeCapture({
      documentType: "equipment_lifecycle_report",
      reportId: "r1",
      suggestionId: "sug-1",
      section: "elr_qualification",
      contentPath: "table",
      commentContent: JSON.stringify({ insertText: "29/06/24" }),
      decision: "accepted",
      suggestionKind: "ai_fix",
      actorUserId: "user-42",
      tenant: "mj",
    });
    expect(accepted?.datasetName).toBe(
      elrDatasetNameForTenant(ELR_DATE_SELECTION_DATASET, "mj")
    );
    expect(accepted?.metadata.captureReason).toBe("accepted");
    expect(accepted?.metadata.decision).toBe("accepted");
    expect(accepted?.metadata.documentType).toBe("equipment_lifecycle_report");
    expect(accepted?.metadata.section).toBe("elr_qualification");
    expect(accepted?.metadata.slice).toBe(ELR_DATE_SELECTION_DATASET);
    expect(accepted?.metadata.suggestionKind).toBe("ai_fix");
    expect(accepted?.metadata.actorUserId).toBe("user-42");
    expect(accepted?.metadata.tenant).toBe("mj");
    expect(accepted?.metadata.capturedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    expect(
      planOutcomeCapture({
        documentType: "equipment_lifecycle_report",
        reportId: "r1",
        suggestionId: "sug-2",
        commentContent: JSON.stringify({
          insertText: "x",
          resolutionReason: "already_present",
        }),
        decision: "dismissed",
      })
    ).toBeNull();
  });

  it("writes mj and demo drafts into separate Langfuse datasets", () => {
    const mj = planOutcomeCapture({
      documentType: "equipment_lifecycle_report",
      reportId: "r1",
      suggestionId: "sug-mj",
      section: "elr_qualification",
      contentPath: "table",
      commentContent: JSON.stringify({ insertText: "29/06/24" }),
      decision: "accepted",
      tenant: "mj",
    });
    const demo = planOutcomeCapture({
      documentType: "equipment_lifecycle_report",
      reportId: "r2",
      suggestionId: "sug-demo",
      section: "elr_qualification",
      contentPath: "table",
      commentContent: JSON.stringify({ insertText: "29/06/24" }),
      decision: "accepted",
      tenant: "demo",
    });
    expect(mj?.datasetName).toBe("elr-date-selection-mj");
    expect(demo?.datasetName).toBe("elr-date-selection-demo");
    expect(mj?.datasetName).not.toBe(demo?.datasetName);
  });

  it("captures an investigation accept into the tenant prose dataset", () => {
    const item = planOutcomeCapture({
      documentType: "investigation_report",
      reportId: "r1",
      suggestionId: "sug-define",
      section: "define",
      contentPath: "narrative",
      commentContent: JSON.stringify({
        insertText: "The batch failed in-process control.",
      }),
      decision: "accepted",
      tenant: "demo",
    });
    expect(item?.datasetName).toBe("elr-prose-claims-demo");
    expect(item?.metadata.documentType).toBe("investigation_report");
    expect(item?.metadata.captureReason).toBe("accepted");
  });
});

describe("isNonUserDismissal", () => {
  it("treats supersession as not a user rejection", () => {
    expect(
      isNonUserDismissal(
        JSON.stringify({ resolutionReason: "superseded_by:other" })
      )
    ).toBe(true);
    expect(isNonUserDismissal(JSON.stringify({ insertText: "x" }))).toBe(
      false
    );
  });
});

describe("shouldRecordSuggestionDecision", () => {
  it("skips already_present dismissals and keeps user accept/dismiss", () => {
    expect(
      shouldRecordSuggestionDecision(
        "dismissed",
        JSON.stringify({ resolutionReason: "already_present" })
      )
    ).toBe(false);
    expect(
      shouldRecordSuggestionDecision("accepted", JSON.stringify({ insertText: "x" }))
    ).toBe(true);
    expect(
      shouldRecordSuggestionDecision("dismissed", JSON.stringify({ insertText: "x" }))
    ).toBe(true);
  });
});

describe("titlePageDatesFromMetadata", () => {
  it("picks identity date fields", () => {
    expect(
      titlePageDatesFromMetadata({
        lastPrqDate: "23/07/25",
        nextPrqDate: "",
        equipmentId: "E/PR/070",
      })
    ).toEqual({ lastPrqDate: "23/07/25" });
  });
});
