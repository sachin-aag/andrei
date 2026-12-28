import { describe, expect, it } from "vitest";
import {
  CHAT_EXTRACT_GOOGLE_MODEL_ID,
  chatAssistantTurnMetadata,
  chatPaceConfig,
} from "./model";
import { DEFAULT_CHAT_PACE, isChatPace } from "./pace";

describe("chat pace config", () => {
  it("defaults to quick", () => {
    expect(DEFAULT_CHAT_PACE).toBe("quick");
  });

  it("runs quick on Flash-Lite with minimal thinking", () => {
    expect(chatPaceConfig("quick")).toEqual({
      modelId: "gemini-3.5-flash-lite",
      thinkingLevel: "minimal",
    });
  });

  it("runs deep on Gemini 3.7 Flash at medium thinking", () => {
    // 3.7 Flash rejects THINKING_LEVEL_MINIMAL (Vertex 400).
    expect(chatPaceConfig("deep")).toEqual({
      modelId: "gemini-3.7-flash",
      thinkingLevel: "medium",
    });
  });

  it("keeps Gemini 3.5 Flash-Lite on parallel page extracts", () => {
    expect(CHAT_EXTRACT_GOOGLE_MODEL_ID).toBe("gemini-3.5-flash-lite");
  });
});

describe("chatAssistantTurnMetadata", () => {
  it("stamps pace config plus the work-product target", () => {
    expect(
      chatAssistantTurnMetadata({
        pace: "quick",
        mode: "plan",
        promptVersion: "chat-v67-plot-confirm",
        chatTarget: "report",
      })
    ).toEqual({
      modelId: "gemini-3.5-flash-lite",
      thinkingLevel: "minimal",
      pace: "quick",
      mode: "plan",
      promptVersion: "chat-v67-plot-confirm",
      chatTarget: "report",
    });
  });

  it("stamps a Switch-to-Analytics offer only when asked", () => {
    expect(
      chatAssistantTurnMetadata({
        pace: "quick",
        mode: "agent",
        promptVersion: "chat-v85-worksheet-switch-send",
        chatTarget: "report",
        switchToAnalytics: true,
      }).switchToAnalytics
    ).toBe(true);
    expect(
      chatAssistantTurnMetadata({
        pace: "quick",
        mode: "agent",
        promptVersion: "chat-v85-worksheet-switch-send",
        chatTarget: "report",
        switchToAnalytics: false,
      }).switchToAnalytics
    ).toBeUndefined();
  });

  it("stamps a Langfuse traceId when the chat route captured one", () => {
    expect(
      chatAssistantTurnMetadata({
        pace: "quick",
        mode: "agent",
        promptVersion: "chat-v100-elr-trace",
        chatTarget: "report",
        traceId: "trace-elr-1",
      }).traceId
    ).toBe("trace-elr-1");
    expect(
      chatAssistantTurnMetadata({
        pace: "quick",
        mode: "agent",
        promptVersion: "chat-v100-elr-trace",
        chatTarget: "report",
      }).traceId
    ).toBeUndefined();
  });

  it("stamps a continuation only when remaining section work exists", () => {
    expect(
      chatAssistantTurnMetadata({
        pace: "quick",
        mode: "agent",
        promptVersion: "chat-v94-section-plan",
        chatTarget: "report",
        continuation: {
          remaining: 2,
          nextLabel: "Calibration",
          itemIndex: 4,
          total: 10,
        },
      }).continuation
    ).toEqual({
      remaining: 2,
      nextLabel: "Calibration",
      itemIndex: 4,
      total: 10,
    });
    expect(
      chatAssistantTurnMetadata({
        pace: "quick",
        mode: "agent",
        promptVersion: "chat-v94-section-plan",
        chatTarget: "report",
      }).continuation
    ).toBeUndefined();
  });
});

describe("isChatPace", () => {
  it("accepts the two surfaced paces", () => {
    expect(isChatPace("quick")).toBe(true);
    expect(isChatPace("deep")).toBe(true);
  });

  it("rejects anything else, so a bad body field falls back to the default", () => {
    expect(isChatPace("thorough")).toBe(false);
    expect(isChatPace("")).toBe(false);
    expect(isChatPace(undefined)).toBe(false);
    expect(isChatPace(null)).toBe(false);
    expect(isChatPace(2)).toBe(false);
  });
});
