import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  upsertElrDatasetItem,
  listAssistantTurnsForReport,
  findProducerForSuggestion,
} = vi.hoisted(() => ({
  upsertElrDatasetItem: vi.fn().mockResolvedValue("written"),
  listAssistantTurnsForReport: vi.fn(),
  findProducerForSuggestion: vi.fn(),
}));

vi.mock("@/db", () => ({
  db: {
    select: vi.fn(),
  },
}));

vi.mock("@/lib/observability/langfuse", () => ({
  isLangfuseEnabled: vi.fn(() => true),
}));

vi.mock("./capture", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./capture")>();
  return { ...actual, upsertElrDatasetItem };
});

vi.mock("./producer", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./producer")>();
  return {
    ...actual,
    listAssistantTurnsForReport,
    findProducerForSuggestion,
  };
});

import { db } from "@/db";
import { captureElrSectionSave } from "./capture-runtime";
import { resetSectionSaveCaptureThrottleForTests } from "./section-save-throttle";

const DRAFT_A =
  "Zero product scrap was attributed to instrument calibration drift.";
const DRAFT_B =
  "The investigation concluded with unbroken traceability to the batch.";
const DRAFT_C =
  "Every hard fact in this paragraph is copied from the protocol header.";
const LIVE_FIELD = "The six calibration records list no out-of-tolerance result.";

function commentRow(id: string, section: string, draft: string) {
  return {
    id,
    section,
    contentPath: "narrative",
    content: JSON.stringify({ insertText: draft }),
    status: "open",
    kind: "ai_fix",
  };
}

function rewritten(text: string) {
  return {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [{ type: "text", text }],
      },
    ],
  };
}

function outputPart(suggestionId: string) {
  return {
    type: "tool-draft_field",
    state: "output-available",
    output: {
      status: "drafted",
      suggestionId,
      section: "improve",
      targetField: "narrative",
    },
  };
}

function mockCommentsSelect(rows: unknown[]) {
  const where = vi.fn().mockResolvedValue(rows);
  const from = vi.fn().mockReturnValue({ where });
  vi.mocked(db.select).mockReturnValueOnce({ from } as never);
  return { where };
}

describe("captureElrSectionSave", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetSectionSaveCaptureThrottleForTests();
    listAssistantTurnsForReport.mockResolvedValue([]);
    findProducerForSuggestion.mockResolvedValue(null);
  });

  afterEach(() => {
    resetSectionSaveCaptureThrottleForTests();
  });

  it("does not recapture comments from other sections", async () => {
    mockCommentsSelect([
      commentRow("sug-define", "define", DRAFT_A),
      commentRow("sug-measure", "measure", DRAFT_B),
    ]);

    await captureElrSectionSave({
      documentType: "investigation_report",
      reportId: "report-1",
      section: "define",
      sectionContent: rewritten(LIVE_FIELD),
      flush: "coalesced",
    });

    expect(upsertElrDatasetItem).toHaveBeenCalledTimes(1);
    expect(upsertElrDatasetItem.mock.calls[0]?.[0]?.suggestionId).toBe(
      "sug-define"
    );
    expect(findProducerForSuggestion).not.toHaveBeenCalled();
    expect(listAssistantTurnsForReport).toHaveBeenCalledTimes(1);
    expect(listAssistantTurnsForReport).toHaveBeenCalledWith({
      reportId: "report-1",
    });
  });

  it("resolves producers with one assistant-turn query for every matched suggestion", async () => {
    mockCommentsSelect([
      commentRow("sug-a", "improve", DRAFT_A),
      commentRow("sug-b", "improve", DRAFT_B),
      commentRow("sug-c", "improve", DRAFT_C),
    ]);
    listAssistantTurnsForReport.mockResolvedValue([
      {
        id: "msg-a",
        sessionId: "chat-1",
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
        sessionId: "chat-1",
        parts: [outputPart("sug-b")],
        metadata: {
          traceId: "trace-b",
          modelId: "gemini-3.7-flash",
          promptVersion: "chat-v100",
        },
        createdAt: new Date("2026-01-02T00:00:00.000Z"),
      },
      {
        id: "msg-c",
        sessionId: "chat-1",
        parts: [outputPart("sug-c")],
        metadata: {
          traceId: "trace-c",
          modelId: "gemini-3.7-flash",
          promptVersion: "chat-v100",
        },
        createdAt: new Date("2026-01-03T00:00:00.000Z"),
      },
    ]);

    await captureElrSectionSave({
      documentType: "investigation_report",
      reportId: "report-1",
      section: "improve",
      sectionContent: rewritten(LIVE_FIELD),
      flush: "coalesced",
    });

    expect(listAssistantTurnsForReport).toHaveBeenCalledTimes(1);
    expect(findProducerForSuggestion).not.toHaveBeenCalled();
    expect(upsertElrDatasetItem).toHaveBeenCalledTimes(3);
    expect(
      upsertElrDatasetItem.mock.calls.map(
        (call) => call[0]?.metadata?.chatSessionId
      )
    ).toEqual(["chat-1", "chat-1", "chat-1"]);
    expect(
      upsertElrDatasetItem.mock.calls.map((call) => call[0]?.sourceTraceId)
    ).toEqual(["trace-a", "trace-b", "trace-c"]);
  });

  it("skips a repeat PATCH of the same payload and flushes a later edit on POST", async () => {
    const comments = [commentRow("sug-a", "improve", DRAFT_A)];
    mockCommentsSelect(comments);
    await captureElrSectionSave({
      documentType: "investigation_report",
      reportId: "report-1",
      section: "improve",
      sectionContent: rewritten(LIVE_FIELD),
      flush: "coalesced",
    });
    expect(upsertElrDatasetItem).toHaveBeenCalledTimes(1);
    expect(listAssistantTurnsForReport).toHaveBeenCalledTimes(1);

    mockCommentsSelect(comments);
    await captureElrSectionSave({
      documentType: "investigation_report",
      reportId: "report-1",
      section: "improve",
      sectionContent: rewritten(LIVE_FIELD),
      flush: "coalesced",
    });
    expect(upsertElrDatasetItem).toHaveBeenCalledTimes(1);
    expect(listAssistantTurnsForReport).toHaveBeenCalledTimes(1);

    const edited = `${LIVE_FIELD} CAPA opened.`;
    mockCommentsSelect(comments);
    await captureElrSectionSave({
      documentType: "investigation_report",
      reportId: "report-1",
      section: "improve",
      sectionContent: rewritten(edited),
      flush: "coalesced",
    });
    expect(upsertElrDatasetItem).toHaveBeenCalledTimes(1);
    expect(listAssistantTurnsForReport).toHaveBeenCalledTimes(1);

    mockCommentsSelect(comments);
    await captureElrSectionSave({
      documentType: "investigation_report",
      reportId: "report-1",
      section: "improve",
      sectionContent: rewritten(edited),
      flush: "immediate",
    });
    expect(upsertElrDatasetItem).toHaveBeenCalledTimes(2);
    expect(listAssistantTurnsForReport).toHaveBeenCalledTimes(2);
    expect(upsertElrDatasetItem.mock.calls[1]?.[0]?.metadata?.editedText).toContain(
      "CAPA opened"
    );
  });
});
