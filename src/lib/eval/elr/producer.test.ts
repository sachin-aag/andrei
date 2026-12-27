import { describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({ db: {} }));

import {
  latestProducerFromTurns,
  messageHasSuggestionId,
  scoreTargetFromProducer,
  traceIdFromMetadata,
} from "./producer";

const outputPart = (suggestionId: string) => ({
  type: "tool-edit_table",
  state: "output-available",
  output: {
    status: "proposed",
    suggestionId,
    section: "elr_qualification",
    targetField: "table",
  },
});

describe("producing turn", () => {
  it("picks the latest assistant turn that still carries the suggestionId", () => {
    const first = {
      id: "msg-1",
      sessionId: "chat-1",
      parts: [outputPart("sug-1")],
      metadata: { traceId: "trace-old" },
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
    };
    const later = {
      id: "msg-2",
      sessionId: "chat-1",
      parts: [outputPart("sug-1")],
      metadata: { traceId: "trace-new" },
      createdAt: new Date("2026-01-02T00:00:00.000Z"),
    };
    const other = {
      id: "msg-3",
      sessionId: "chat-1",
      parts: [outputPart("sug-other")],
      metadata: { traceId: "trace-other" },
      createdAt: new Date("2026-01-03T00:00:00.000Z"),
    };
    const producer = latestProducerFromTurns([first, other, later], "sug-1");
    expect(producer?.id).toBe("msg-2");
    expect(traceIdFromMetadata(producer?.metadata)).toBe("trace-new");
  });

  it("falls back to the chat session, then the report, when no traceId is stored", () => {
    const producer = {
      id: "msg-1",
      sessionId: "chat-1",
      parts: [outputPart("sug-1")],
      metadata: {},
      createdAt: new Date(),
    };
    expect(
      scoreTargetFromProducer({
        suggestionId: "sug-1",
        reportId: "rpt-1",
        producer,
      })
    ).toEqual({
      suggestionId: "sug-1",
      sessionId: "chat-1",
      chatMessageId: "msg-1",
    });
    expect(
      scoreTargetFromProducer({
        suggestionId: "sug-1",
        reportId: "rpt-1",
        producer: null,
      })
    ).toEqual({
      suggestionId: "sug-1",
      sessionId: "rpt-1",
    });
  });

  it("does not match a suggestionId that is only in unrelated text", () => {
    expect(
      messageHasSuggestionId(
        [{ type: "text", text: "see sug-1 in the doc" }],
        "sug-1"
      )
    ).toBe(false);
  });
});
