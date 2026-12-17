import { describe, expect, it } from "vitest";
import type { UIMessage } from "ai";
import { getContinuationLabel } from "./chat-panel";

function userMessage(id: string, text: string, metadata?: unknown): UIMessage {
  return {
    id,
    role: "user",
    parts: [{ type: "text", text }],
    ...(metadata ? { metadata } : {}),
  } as UIMessage;
}

function assistantMessage(id: string, metadata?: unknown): UIMessage {
  return {
    id,
    role: "assistant",
    parts: [{ type: "text", text: "Response" }],
    ...(metadata ? { metadata } : {}),
  } as UIMessage;
}

describe("getContinuationLabel", () => {
  it("returns null for a non-continuation assistant message", () => {
    const messages: UIMessage[] = [
      userMessage("1", "Draft the remaining sections"),
      assistantMessage("2"),
    ];
    expect(getContinuationLabel(messages, 1)).toBeNull();
  });

  it("returns the nextLabel when the assistant follows an auto-continue user message", () => {
    const messages: UIMessage[] = [
      userMessage("1", "Draft the remaining sections"),
      assistantMessage("2", {
        continuation: {
          remaining: 3,
          nextLabel: "Measure",
          itemIndex: 2,
          total: 5,
        },
      }),
      userMessage("3", "Continue the remaining sections.", {
        autoContinue: true,
      }),
      assistantMessage("4"),
    ];
    expect(getContinuationLabel(messages, 3)).toBe("Measure");
  });

  it("returns null when the previous user message is not an auto-continue", () => {
    const messages: UIMessage[] = [
      assistantMessage("1", {
        continuation: {
          remaining: 3,
          nextLabel: "Measure",
          itemIndex: 2,
          total: 5,
        },
      }),
      userMessage("2", "What's the status?"),
      assistantMessage("3"),
    ];
    expect(getContinuationLabel(messages, 2)).toBeNull();
  });

  it("returns null for user messages", () => {
    const messages: UIMessage[] = [
      userMessage("1", "Hello"),
    ];
    expect(getContinuationLabel(messages, 0)).toBeNull();
  });

  it("returns null when no previous assistant message has continuation metadata", () => {
    const messages: UIMessage[] = [
      userMessage("1", "Draft the remaining sections"),
      assistantMessage("2"),
      userMessage("3", "Continue the remaining sections.", {
        autoContinue: true,
      }),
      assistantMessage("4"),
    ];
    expect(getContinuationLabel(messages, 3)).toBeNull();
  });

  it("finds continuation from earlier assistant message, skipping user messages", () => {
    const messages: UIMessage[] = [
      userMessage("1", "Draft the remaining sections"),
      assistantMessage("2", {
        continuation: {
          remaining: 2,
          nextLabel: "Analyze",
          itemIndex: 3,
          total: 5,
        },
      }),
      userMessage("3", "Continue the remaining sections.", {
        autoContinue: true,
      }),
      assistantMessage("4"),
    ];
    expect(getContinuationLabel(messages, 3)).toBe("Analyze");
  });
});
