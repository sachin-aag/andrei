/**
 * Attach `suggestion_decision` to the producing chat trace and ingest the
 * ELR draft (no-op without Langfuse keys). Skips `already_present` /
 * `superseded_by` dismissals — those are not user rejections. Never throws
 * to the comment route.
 */

import { recordSuggestionDecisionScore } from "@/lib/observability/langfuse-scores";
import { captureElrSuggestionOutcome, isNonUserDismissal } from "./capture";
import {
  findProducerForSuggestion,
  modelIdFromMetadata,
  promptVersionFromMetadata,
  scoreTargetFromProducer,
} from "./producer";

export type RecordUserSuggestionDecisionParams = {
  reportId: string;
  documentType: string;
  documentNo?: string | null;
  reportMetadata?: unknown;
  suggestionId: string;
  decision: "accepted" | "dismissed";
  section?: string | null;
  contentPath?: string | null;
  kind: string;
  commentContent: string;
  actorUserId?: string;
};

export function shouldRecordSuggestionDecision(
  decision: "accepted" | "dismissed",
  commentContent: string | undefined
): boolean {
  return !(decision === "dismissed" && isNonUserDismissal(commentContent));
}

export async function recordUserSuggestionDecision(
  params: RecordUserSuggestionDecisionParams
): Promise<void> {
  try {
    if (!shouldRecordSuggestionDecision(params.decision, params.commentContent)) {
      return;
    }
    const producer = await findProducerForSuggestion({
      reportId: params.reportId,
      suggestionId: params.suggestionId,
    });
    const target = scoreTargetFromProducer({
      suggestionId: params.suggestionId,
      reportId: params.reportId,
      producer,
    });
    await recordSuggestionDecisionScore({
      reportId: params.reportId,
      traceId: target.traceId,
      sessionId: target.sessionId,
      decision: params.decision,
      suggestionId: params.suggestionId,
      section: params.section ?? undefined,
      contentPath: params.contentPath ?? undefined,
      reason: `${params.kind} ${params.decision}`,
    });
    await captureElrSuggestionOutcome({
      documentType: params.documentType,
      reportId: params.reportId,
      documentNo: params.documentNo,
      reportMetadata: params.reportMetadata,
      suggestionId: params.suggestionId,
      section: params.section,
      contentPath: params.contentPath,
      commentContent: params.commentContent,
      decision: params.decision,
      resolutionContent: params.commentContent,
      modelId: modelIdFromMetadata(producer?.metadata),
      promptVersion: promptVersionFromMetadata(producer?.metadata),
      chatSessionId: target.sessionId,
      chatMessageId: target.chatMessageId,
      traceId: target.traceId,
      suggestionKind: params.kind,
      actorUserId: params.actorUserId,
    });
  } catch (err) {
    console.error("elr-eval: record suggestion decision failed", err);
  }
}
