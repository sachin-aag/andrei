import { NextResponse, after } from "next/server";
import {
  streamText,
  convertToModelMessages,
  type UIMessage,
} from "ai";
import { db } from "@/db";
import { chatMessages } from "@/db/schema";
import { requireAnalyticsAccess } from "@/lib/statistical-analysis/access";
import { buildAnalyticsChatSystemPrompt } from "@/lib/statistical-analysis/chat-prompt";
import { ANALYTICS_CHAT_PROMPT_VERSION } from "@/lib/statistical-analysis/chat-prompt";
import { buildAnalyticsChatTools } from "@/lib/statistical-analysis/chat-tools";
import { auditActorFromUser } from "@/lib/audit";
import {
  createAnalyticsSearchGate,
  prepareAnalyticsChatStep,
} from "@/lib/statistical-analysis/search-loop";
import { getOrCreateReportAnalytics } from "@/lib/statistical-analysis/store";
import { rowCount } from "@/lib/statistical-analysis/worksheet";
import { buildStubAnalyticsChatModel } from "@/lib/statistical-analysis/stub-chat-model";
import {
  CHAT_EXTRACT_GOOGLE_MODEL_ID,
  chatAssistantTurnMetadata,
  chatPaceConfig,
  resolveChatLanguageModel,
} from "@/lib/ai/chat/model";
import { chatUserTurnMetadata } from "@/lib/ai/chat/message-target";
import { DEFAULT_CHAT_PACE, isChatPace, type ChatPace } from "@/lib/ai/chat/pace";
import {
  isChatMode,
  type ChatMode,
} from "@/lib/ai/chat/system-prompt";
import { messagesWithComposerModeReminder } from "@/lib/ai/chat/composer-mode-reminder";
import {
  createChatSession,
  findChatSession,
  touchChatSession,
} from "@/lib/ai/chat/sessions";
import {
  clearAssistantTurn,
  drainSseStream,
  isAssistantTurnCancelRequested,
  tryMarkAssistantTurnRunning,
} from "@/lib/ai/chat/background-turn";
import { buildGeminiThoughtSummaryProviderOptions } from "@/lib/eval/eval-generation-options";
import { isTestStubChat } from "@/lib/test/ai-bypass";
import {
  endActiveLangfuseObservation,
  flushLangfuseTraces,
  getActiveTraceId,
  langfuseGenerateTextTelemetry,
  observeRouteHandler,
  setRouteObservationIO,
  withPropagatedAttributes,
} from "@/lib/observability/langfuse";
import {
  aiBudgetExceededResponse,
  assertAiBudgetAvailable,
  isAiBudgetExceededError,
  recordAiUsage,
} from "@/lib/ai/usage";
import { detectCourseCorrection } from "@/lib/ai/chat/course-correction";
import {
  recordUserCourseCorrectScore,
  flushLangfuseScores,
} from "@/lib/observability/langfuse-scores";
import { captureElrChatTurnFromDb } from "@/lib/eval/elr/capture-runtime";
import { listReadyDocumentsForReport } from "@/lib/attachments/retrieval";
import {
  buildAnalyticsMentionBlock,
  mentionedAnalyticsAttachmentIds,
  parseAnalyticsChatMentions,
  primaryTaggedSheetId,
  resolveAnalyticsChatMentions,
} from "@/lib/statistical-analysis/mentions";
import { recoverDocumentMentionIds } from "@/lib/ai/chat/mentions";
import { sanitizeChatMessagesForModel } from "@/lib/ai/chat/image-parts";
import { compactChatToolHistoryForModel, compactInTurnModelMessages } from "@/lib/ai/chat/compact-tool-history";
import { geminiSafeModelMessages } from "@/lib/ai/chat/gemini-messages";
import { repairChatToolCall } from "@/lib/ai/chat/repair-tool-call";
import {
  advertisedChatToolNames,
  withUnsupportedChatToolFallback,
} from "@/lib/ai/chat/unsupported-tool";
import {
  messageHasChatImage,
  recentAssistantMessageTexts,
  restrictToolsForIntent,
} from "@/lib/ai/chat/user-intent";
import { resolveChatUserIntent } from "@/lib/ai/chat/resolve-user-intent";
import {
  captureChatAssistantFailure,
  captureChatTurnDeadlineAbort,
} from "@/lib/ai/chat/chat-failure-telemetry";
import {
  abortChatTurnForCancel,
  CHAT_ASSISTANT_ERROR_MESSAGE,
  chatUiStreamErrorText,
  consumeAssistantStreamWithBudget,
  formatChatLlmError,
  isChatTurnDeadlineReached,
  isFailedChatFinishReason,
  partsForPersistedAssistantTurn,
  remainingChatAbortMs,
  scheduleChatTurnDeadline,
} from "@/lib/ai/chat/assistant-turn";
import { rewriteAskAssistantParts } from "@/lib/ai/chat/ask-citation-rewrite";
import { rewriteUnlandedWriteParts } from "@/lib/ai/chat/unlanded-write-rewrite";

export const maxDuration = 300;

function lastUserMessage(messages: UIMessage[]): UIMessage | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === "user") return messages[i]!;
  }
  return null;
}

function messageText(message: UIMessage | null): string {
  if (!message) return "";
  return (message.parts ?? [])
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map((p) => p.text)
    .join(" ")
    .trim();
}

async function handleAnalyticsChatPost(
  req: Request,
  { params }: { params: Promise<{ reportId: string }> }
) {
  const turnStartedAtMs = Date.now();
  const { reportId } = await params;
  const access = await requireAnalyticsAccess(reportId, "view");
  if (!access.ok) return access.response;
  const { user, report, canEdit } = access;

  const body = (await req.json().catch(() => ({}))) as {
    messages?: UIMessage[];
    sessionId?: string;
    pace?: unknown;
    mode?: unknown;
    mentions?: unknown;
  };
  const messages = compactChatToolHistoryForModel(
    sanitizeChatMessagesForModel(
      Array.isArray(body.messages) ? body.messages : []
    )
  );
  if (messages.length === 0) {
    return NextResponse.json({ error: "No messages" }, { status: 400 });
  }

  let sessionId = body.sessionId?.trim() || "";
  if (sessionId) {
    const found = await findChatSession(
      reportId,
      sessionId
    );
    if (!found) sessionId = "";
  }
  if (!sessionId) {
    sessionId = (await createChatSession(reportId)).id;
  }

  const claimed = await tryMarkAssistantTurnRunning(sessionId);
  if (!claimed) {
    return NextResponse.json(
      { error: "The assistant is still working on the previous reply." },
      { status: 409 }
    );
  }

  const mode: ChatMode = isChatMode(body.mode) ? body.mode : "agent";
  const userMsg = lastUserMessage(messages);
  const userText = messageText(userMsg);
  const recentTexts = recentAssistantMessageTexts(messages);
  const userIntent = await resolveChatUserIntent({
    userText,
    recentAssistantTexts: recentTexts,
    hasChatImages: messageHasChatImage(userMsg?.parts),
    surface: "analytics",
    mode,
    reportId,
    userId: user.id,
  });

  // Detect course correction — user contradicting or overriding prior LLM output.
  const courseCorrection = detectCourseCorrection({
    userText,
    recentAssistantTexts: recentTexts,
    hasPriorAssistantOutput: recentTexts.length > 0,
  });
  const langfuseTraceId = getActiveTraceId() ?? undefined;
  if (courseCorrection.detected) {
    after(async () => {
      await recordUserCourseCorrectScore({
        traceId: langfuseTraceId,
        sessionId,
        reportId,
        reason: courseCorrection.reason,
        previousAssistantText: recentTexts[0],
        userText,
      });
      await flushLangfuseScores();
    });
  }

  if (userMsg) {
    try {
      await db.insert(chatMessages).values({
        reportId,
        sessionId,
        role: "user",
        parts: userMsg.parts ?? [],
        metadata: chatUserTurnMetadata("analytics"),
        authorId: user.id,
      });
      await touchChatSession(sessionId, userText || null);
    } catch (err) {
      console.error("analytics-chat: failed to persist user message", err);
      await clearAssistantTurn(sessionId);
      return NextResponse.json(
        { error: "Failed to save your message. Please try again." },
        { status: 500 }
      );
    }
  }

  const [documents, analytics] = await Promise.all([
    listReadyDocumentsForReport(reportId),
    getOrCreateReportAnalytics(reportId),
  ]);

  // A filled worksheet means a plot request is not premature, whatever this
  // turn has done so far.
  const worksheetHasData = rowCount(analytics.worksheet) > 0;

  const requestedMentions = parseAnalyticsChatMentions(body.mentions);
  const requestedDocumentIds = new Set(
    requestedMentions
      .filter((mention) => mention.type === "document")
      .map((mention) => mention.id)
  );
  const recoveredDocumentIds = recoverDocumentMentionIds(userText, documents).filter(
    (id) => !requestedDocumentIds.has(id)
  );
  const mentions = resolveAnalyticsChatMentions(
    [
      ...requestedMentions,
      ...recoveredDocumentIds.map((id) => ({ type: "document" as const, id })),
    ],
    documents,
    analytics
  );
  const pinnedAttachmentIds = mentionedAnalyticsAttachmentIds(mentions);
  const focusedSheetId = primaryTaggedSheetId(mentions);
  const canWrite = mode === "agent" && canEdit;
  const searchGate = createAnalyticsSearchGate();
  const system = buildAnalyticsChatSystemPrompt({
    documentNo: report.documentNo,
    status: report.status,
    documents,
    analytics,
    canEdit,
    mode,
    mentionBlock: buildAnalyticsMentionBlock(mentions),
    intent: userIntent.kind,
  });
  const builtTools = buildAnalyticsChatTools({
        reportId,
        canEdit: canWrite,
        documentType: report.documentType,
        searchGate,
        pinnedAttachmentIds,
        focusedSheetId,
        actor: auditActorFromUser(user),
        turnStartedAtMs,
      });
  const tools = withUnsupportedChatToolFallback(
    userIntent.kind === "social"
      ? restrictToolsForIntent(builtTools, "social", "analytics")
      : canWrite
        ? builtTools
        : restrictToolsForIntent(builtTools, userIntent.kind, "analytics")
  );
  const advertisedTools = advertisedChatToolNames(
    restrictToolsForIntent(tools, userIntent.kind, "analytics")
  );
  const pace: ChatPace = isChatPace(body.pace) ? body.pace : DEFAULT_CHAT_PACE;
  const paceConfig = chatPaceConfig(pace);
  const model = isTestStubChat()
    ? await buildStubAnalyticsChatModel()
    : resolveChatLanguageModel(pace);

  const turnAbort = new AbortController();
  const stopDeadline = scheduleChatTurnDeadline(turnAbort, turnStartedAtMs);
  const cancelPoll = setInterval(() => {
    void isAssistantTurnCancelRequested(sessionId).then((requested) => {
      if (requested) abortChatTurnForCancel(turnAbort);
    });
  }, 1_000);
  const stopTurnGuards = () => {
    stopDeadline();
    clearInterval(cancelPoll);
  };

  let result;
  try {
    if (!isTestStubChat()) {
      await assertAiBudgetAvailable();
    }
    const modelMessages = geminiSafeModelMessages(
      messagesWithComposerModeReminder(
        await convertToModelMessages(messages),
        mode
      )
    );
    setRouteObservationIO({
      input: {
        reportId,
        sessionId,
        mode,
        pace,
        userText: userText.slice(0, 500),
      },
    });
    result = withPropagatedAttributes(
      {
        sessionId,
        userId: user.id,
        traceName: "analytics-chat",
        tags: ["analytics-chat", mode, pace],
        metadata: {
          reportId,
          documentNo: String(report.documentNo ?? ""),
          documentType: report.documentType,
          mode,
          pace,
          canEdit: canWrite,
          user_course_corrected: courseCorrection.detected,
        },
      },
      () =>
        streamText({
      model,
      system,
      allowSystemInMessages: false,
      messages: modelMessages,
      tools,
      activeTools: advertisedTools,
      experimental_repairToolCall: repairChatToolCall,
      stopWhen: async () => {
        // Cancel or wall-clock deadline. No tool-step cap. Loop guards
        // live in prepareStep.
        if (isChatTurnDeadlineReached(turnStartedAtMs)) return true;
        return isAssistantTurnCancelRequested(sessionId);
      },
      prepareStep: ({ steps, messages }) => {
        const prepared = prepareAnalyticsChatStep({
          steps,
          canEdit: canWrite,
          searchGate,
          intent: userIntent.kind,
          intentReason: userIntent.reason,
          worksheetHasData,
        });
        const compacted = geminiSafeModelMessages(
          compactInTurnModelMessages(messages)
        );
        if (!prepared) return { messages: compacted };
        return {
          activeTools: prepared.activeTools,
          ...(prepared.toolChoice ? { toolChoice: prepared.toolChoice } : {}),
          messages: compacted,
        };
      },
      abortSignal: turnAbort.signal,
      timeout: { totalMs: Math.max(1, remainingChatAbortMs(turnStartedAtMs)) },
      providerOptions: buildGeminiThoughtSummaryProviderOptions({
        thinkingLevel: paceConfig.thinkingLevel,
      }),
      onError: ({ error }) => {
        console.error("analytics-chat: llm stream error", {
          reportId,
          sessionId,
          error: formatChatLlmError(error),
        });
      },
      ...langfuseGenerateTextTelemetry({
        functionId: "analytics-chat",
        metadata: {
          reportId,
          sessionId,
          canEdit: canWrite,
          mode,
          chatPromptVersion: ANALYTICS_CHAT_PROMPT_VERSION,
          pace,
          chatModelId: paceConfig.modelId,
          chatThinkingLevel: paceConfig.thinkingLevel,
          chatExtractModelId: CHAT_EXTRACT_GOOGLE_MODEL_ID,
          taggedDocuments: mentions.documents.length,
          recoveredDocumentTags: recoveredDocumentIds.length,
          taggedSheets: mentions.sheets.length,
          taggedAnalyses: mentions.analyses.length,
          userIntent: userIntent.kind,
          userIntentReason: userIntent.reason,
          user_course_corrected: courseCorrection.detected,
        },
      }),
    })
    );
  } catch (err) {
    stopTurnGuards();
    endActiveLangfuseObservation();
    await clearAssistantTurn(sessionId);
    if (isAiBudgetExceededError(err)) {
      return aiBudgetExceededResponse(err);
    }
    console.error("analytics-chat: failed to start assistant stream", {
      reportId,
      sessionId,
      error: formatChatLlmError(err),
    });
    await captureChatAssistantFailure({
      error: err,
      userId: user.id,
      reportId,
      sessionId,
      surface: "analytics",
      site: "stream_start",
    });
    return NextResponse.json(
      { error: CHAT_ASSISTANT_ERROR_MESSAGE },
      { status: 500 }
    );
  }

  after(async () => {
    try {
      const outcome = await consumeAssistantStreamWithBudget(() =>
        result.consumeStream()
      );
      if (outcome === "timed_out") {
        console.error("analytics-chat: consumeStream exceeded budget", {
          reportId,
          sessionId,
        });
        await captureChatAssistantFailure({
          error: new Error("consumeStream exceeded budget"),
          userId: user.id,
          reportId,
          sessionId,
          surface: "analytics",
          site: "consume_timeout",
        });
      } else if (!isTestStubChat()) {
        const usage = await result.totalUsage;
        await recordAiUsage({
          feature: "analytics_chat",
          modelId: paceConfig.modelId,
          usage,
          reportId,
          userId: user.id,
        });
      }
      await flushLangfuseTraces();
      endActiveLangfuseObservation();
    } finally {
      stopTurnGuards();
      await clearAssistantTurn(sessionId);
    }
  });

  return result.toUIMessageStreamResponse({
    originalMessages: messages,
    sendReasoning: true,
    messageMetadata: () => ({ chatTarget: "analytics" as const }),
    consumeSseStream: ({ stream }) => {
      void drainSseStream(stream);
    },
    onError: (error) => {
      const formatted = chatUiStreamErrorText(error);
      if (formatted.recoverable) {
        console.warn("analytics-chat: recoverable tool error in stream", {
          reportId,
          sessionId,
          error: formatChatLlmError(error),
        });
        return formatted.text;
      }
      console.error("analytics-chat: assistant stream error", {
        reportId,
        sessionId,
        error: formatChatLlmError(error),
      });
      const reportFailure = () =>
        captureChatAssistantFailure({
          error,
          userId: user.id,
          reportId,
          sessionId,
          surface: "analytics",
          site: "stream_error",
        });
      try {
        after(reportFailure);
      } catch {
        void reportFailure();
      }
      return formatted.text;
    },
    onFinish: async ({ responseMessage, isAborted, finishReason }) => {
      stopTurnGuards();
      const persisted = partsForPersistedAssistantTurn({
        parts: responseMessage.parts,
        isAborted,
        finishReason,
      });
      const deadlineAbort = await captureChatTurnDeadlineAbort({
        startedAtMs: turnStartedAtMs,
        abortReason: turnAbort.signal.reason,
        isAborted,
        finishReason,
        userId: user.id,
        reportId,
        sessionId,
        surface: "analytics",
      });
      if (deadlineAbort) {
        console.warn("analytics-chat: wall-clock deadline abort", {
          reportId,
          sessionId,
          finishReason: finishReason ?? "unknown",
          isAborted,
          durationMs: Date.now() - turnStartedAtMs,
        });
      } else if (persisted.interrupted) {
        console.warn("analytics-chat: interrupted assistant turn", {
          reportId,
          sessionId,
          finishReason: finishReason ?? "unknown",
          isAborted,
        });
      } else if (persisted.incomplete) {
        console.warn("analytics-chat: incomplete assistant turn", {
          reportId,
          sessionId,
          finishReason: finishReason ?? "unknown",
        });
      } else if (
        persisted.emptyFailure ||
        isFailedChatFinishReason(finishReason)
      ) {
        console.error("analytics-chat: empty or failed assistant turn", {
          reportId,
          sessionId,
          finishReason: finishReason ?? "unknown",
          emptyFailure: persisted.emptyFailure,
        });
        await captureChatAssistantFailure({
          error: new Error("empty or failed assistant turn"),
          userId: user.id,
          reportId,
          sessionId,
          surface: "analytics",
          site: "empty_turn",
          extra: {
            finishReason: finishReason ?? "unknown",
            emptyFailure: persisted.emptyFailure,
          },
        });
      }
      try {
        const persistedParts = rewriteUnlandedWriteParts(
          rewriteAskAssistantParts({
            mode,
            parts: persisted.parts,
            history: messages,
            response: {
              id: responseMessage.id,
              role: "assistant",
              parts: persisted.parts,
            },
          })
        );
        const [inserted] = await db
          .insert(chatMessages)
          .values({
            reportId,
            sessionId,
            role: "assistant",
            parts: persistedParts,
            metadata: chatAssistantTurnMetadata({
              pace,
              mode,
              promptVersion: ANALYTICS_CHAT_PROMPT_VERSION,
              chatTarget: "analytics",
              traceId: langfuseTraceId,
            }),
            authorId: null,
          })
          .returning({ id: chatMessages.id });
        await touchChatSession(sessionId, null);
        after(async () => {
          await captureElrChatTurnFromDb({
            documentType: report.documentType,
            reportId,
            documentNo: report.documentNo,
            reportMetadata: report.metadata,
            sessionId,
            chatMessageId: inserted?.id,
            traceId: langfuseTraceId,
            userRequest: userText,
            parts: persistedParts,
            modelId: paceConfig.modelId,
            promptVersion: ANALYTICS_CHAT_PROMPT_VERSION,
          });
        });
      } catch (err) {
        console.error("analytics-chat: failed to persist assistant message", err);
      } finally {
        setRouteObservationIO({
          output: {
            reportId,
            sessionId,
            finishReason: finishReason ?? null,
            isAborted,
          },
        });
        endActiveLangfuseObservation();
        await clearAssistantTurn(sessionId);
      }
    },
  });
}

export const POST = observeRouteHandler(
  "analytics-chat",
  handleAnalyticsChatPost,
  { endOnExit: false }
);
