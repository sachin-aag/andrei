/**
 * The producing turn for a suggestion is the latest assistant message whose
 * tool output still carries that suggestionId (folding reuses the id across
 * turns). Older rows have no stored `traceId`: fall back to the chat session
 * id if the producing message is found, else the report id (inline /suggestions
 * traces already use reportId as session).
 */

import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { chatMessages } from "@/db/schema";
import { extractSuggestionIdFromToolOutput } from "./drafts";

export type ChatAssistantTurnLookup = {
  id: string;
  sessionId: string | null;
  parts: unknown;
  metadata: unknown;
  createdAt: Date;
};

export type SuggestionScoreTarget = {
  suggestionId: string;
  /** Langfuse trace of the producing turn, when stored. */
  traceId?: string;
  /**
   * Langfuse session: producing chat session if found, otherwise reportId
   * (inline suggestions from `/suggestions` share that session).
   */
  sessionId: string;
  chatMessageId?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function traceIdFromMetadata(metadata: unknown): string | undefined {
  if (!isRecord(metadata)) return undefined;
  const traceId = metadata.traceId;
  if (typeof traceId !== "string" || !traceId.trim()) return undefined;
  return traceId.trim();
}

export function modelIdFromMetadata(metadata: unknown): string | undefined {
  if (!isRecord(metadata)) return undefined;
  const modelId = metadata.modelId;
  if (typeof modelId !== "string" || !modelId.trim()) return undefined;
  return modelId.trim();
}

export function promptVersionFromMetadata(metadata: unknown): string | undefined {
  if (!isRecord(metadata)) return undefined;
  const promptVersion = metadata.promptVersion;
  if (typeof promptVersion !== "string" || !promptVersion.trim()) {
    return undefined;
  }
  return promptVersion.trim();
}

export function messageHasSuggestionId(
  parts: unknown,
  suggestionId: string
): boolean {
  if (!Array.isArray(parts)) return false;
  for (const part of parts) {
    if (!isRecord(part)) continue;
    const found = extractSuggestionIdFromToolOutput(part.output);
    if (found === suggestionId) return true;
  }
  return false;
}

/**
 * Latest assistant turn (by `createdAt`) whose parts include `suggestionId`.
 */
export function latestProducerFromTurns(
  turns: readonly ChatAssistantTurnLookup[],
  suggestionId: string
): ChatAssistantTurnLookup | null {
  const matches = turns.filter((turn) =>
    messageHasSuggestionId(turn.parts, suggestionId)
  );
  if (matches.length === 0) return null;
  return matches.reduce((latest, turn) =>
    turn.createdAt > latest.createdAt ? turn : latest
  );
}

export function scoreTargetFromProducer(input: {
  suggestionId: string;
  reportId: string;
  producer: ChatAssistantTurnLookup | null;
}): SuggestionScoreTarget {
  const traceId = input.producer
    ? traceIdFromMetadata(input.producer.metadata)
    : undefined;
  const sessionId =
    input.producer?.sessionId?.trim() || input.reportId;
  return {
    suggestionId: input.suggestionId,
    ...(traceId ? { traceId } : {}),
    sessionId,
    ...(input.producer ? { chatMessageId: input.producer.id } : {}),
  };
}

/** Newest assistant turns loaded for in-memory producer match (section save). */
export const ASSISTANT_TURN_LOOKUP_LIMIT = 64;

const assistantTurnColumns = {
  id: chatMessages.id,
  sessionId: chatMessages.sessionId,
  parts: chatMessages.parts,
  metadata: chatMessages.metadata,
  createdAt: chatMessages.createdAt,
} as const;

/**
 * One bounded select of assistant turns for the report. Section-save capture
 * matches suggestion ids in memory via {@link latestProducerFromTurns} instead
 * of an N+1 `parts::text LIKE` per item.
 */
export async function listAssistantTurnsForReport(input: {
  reportId: string;
  limit?: number;
}): Promise<ChatAssistantTurnLookup[]> {
  return db
    .select(assistantTurnColumns)
    .from(chatMessages)
    .where(
      and(
        eq(chatMessages.reportId, input.reportId),
        eq(chatMessages.role, "assistant")
      )
    )
    .orderBy(desc(chatMessages.createdAt))
    .limit(input.limit ?? ASSISTANT_TURN_LOOKUP_LIMIT);
}

export async function findProducerForSuggestion(input: {
  reportId: string;
  suggestionId: string;
}): Promise<ChatAssistantTurnLookup | null> {
  const rows = await db
    .select(assistantTurnColumns)
    .from(chatMessages)
    .where(
      and(
        eq(chatMessages.reportId, input.reportId),
        eq(chatMessages.role, "assistant"),
        sql`${chatMessages.parts}::text like ${"%" + input.suggestionId + "%"}`
      )
    )
    .orderBy(desc(chatMessages.createdAt))
    .limit(8);

  return latestProducerFromTurns(rows, input.suggestionId);
}

export async function resolveSuggestionScoreTarget(input: {
  reportId: string;
  suggestionId: string;
}): Promise<SuggestionScoreTarget> {
  const producer = await findProducerForSuggestion(input);
  return scoreTargetFromProducer({ ...input, producer });
}

/** Latest assistant turn that stored a Langfuse traceId (agent_turn fallback). */
export async function findLatestTracedAssistantTurn(input: {
  reportId: string;
}): Promise<ChatAssistantTurnLookup | null> {
  const [row] = await db
    .select({
      id: chatMessages.id,
      sessionId: chatMessages.sessionId,
      parts: chatMessages.parts,
      metadata: chatMessages.metadata,
      createdAt: chatMessages.createdAt,
    })
    .from(chatMessages)
    .where(
      and(
        eq(chatMessages.reportId, input.reportId),
        eq(chatMessages.role, "assistant"),
        sql`${chatMessages.metadata}->>'traceId' is not null`
      )
    )
    .orderBy(desc(chatMessages.createdAt))
    .limit(1);
  return row ?? null;
}
