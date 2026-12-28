/**
 * Suggestion-draft capture for every document type. Always on when Langfuse
 * keys exist. Runs in `after()` / fire-and-forget — never throws to the chat
 * or comment route. Writes tenant-scoped datasets (`elr-date-selection-mj`).
 * Traces are seeds, not ground truth: `expectedOutput` stays empty until a
 * verified gold item is synced. Do not sample on every autosave — autosave
 * records a heavy edit of an open AI draft, or a post-accept edit of a
 * resolved draft (live field vs `suggestionIntent`, else `isHeavyEdit`) —
 * scoped to the saved section, not the whole report. Human-edited text lives
 * on `metadata.editedText`; `modelOutput` stays the original AI draft.
 */

import { LangfuseClient } from "@langfuse/client";
import { parseAiFixCommentContent } from "@/lib/ai/suggestion-gating";
import { isLangfuseEnabled } from "@/lib/observability/langfuse";
import { parseResolutionReason } from "@/lib/suggestions/supersession";
import { resolveCustomerId } from "@/lib/customers/resolve";
import {
  datasetForDraft,
  ELR_DATE_SELECTION_DATASET,
  ELR_PROSE_CLAIMS_DATASET,
  elrDatasetNameForTenant,
  type ElrCaptureReason,
  type ElrCitedPage,
  type ElrEvalItemInput,
  type ElrEvalItemMetadata,
  type ElrExtractedDraft,
  type ElrSliceName,
  type ElrTitlePageDates,
} from "./types";
import { elrDatasetSampleRate } from "./env";
import {
  draftTextFromCommentContent,
  extractDraftsFromChatParts,
  isEditedAfterApply,
  isHeavyEdit,
  sampleById,
} from "./drafts";
import { redactElrValue } from "./redact";
import {
  latestProducerFromTurns,
  modelIdFromMetadata,
  promptVersionFromMetadata,
  scoreTargetFromProducer,
  type ChatAssistantTurnLookup,
} from "./producer";

const DATASET_DESCRIPTIONS: Record<string, string> = {
  [ELR_DATE_SELECTION_DATASET]:
    "Date-bearing drafts (ELR qualification / PRQ / calibration dates, and other identity/table dates). Seeds from accepted, dismissed, heavily edited, or sampled turns — not ground truth until review_status is human_verified.",
  [ELR_PROSE_CLAIMS_DATASET]:
    "Narrative drafts (assessments, conclusions, overclaim class) across document types. Seeds from accepted, dismissed, heavily edited, or sampled turns — not ground truth until review_status is human_verified.",
};

export function tenantIdFromEnv(): string {
  try {
    return resolveCustomerId();
  } catch {
    return (
      process.env.ANDREI_CUSTOMER?.trim() ||
      process.env.NEXT_PUBLIC_ANDREI_CUSTOMER?.trim() ||
      "unknown"
    );
  }
}

let langfuseClient: LangfuseClient | null = null;
const ensuredDatasets = new Set<string>();

function getClient(): LangfuseClient | null {
  if (!isLangfuseEnabled()) {
    langfuseClient = null;
    return null;
  }
  if (langfuseClient) return langfuseClient;
  langfuseClient = new LangfuseClient({
    publicKey: process.env.LANGFUSE_PUBLIC_KEY!,
    secretKey: process.env.LANGFUSE_SECRET_KEY!,
    baseUrl: process.env.LANGFUSE_BASE_URL,
  });
  return langfuseClient;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function isNonUserDismissal(content: string | undefined): boolean {
  const reason = content ? parseResolutionReason(content) : undefined;
  if (!reason) return false;
  return reason === "already_present" || reason.startsWith("superseded_by:");
}

export function titlePageDatesFromMetadata(
  metadata: unknown
): ElrTitlePageDates {
  if (!isRecord(metadata)) return {};
  const pick = (key: string): string | undefined => {
    const value = metadata[key];
    return typeof value === "string" && value.trim() ? value.trim() : undefined;
  };
  return {
    ...(pick("periodFrom") ? { periodFrom: pick("periodFrom") } : {}),
    ...(pick("periodTo") ? { periodTo: pick("periodTo") } : {}),
    ...(pick("lastPrqNo") ? { lastPrqNo: pick("lastPrqNo") } : {}),
    ...(pick("lastPrqDate") ? { lastPrqDate: pick("lastPrqDate") } : {}),
    ...(pick("nextPrqDate") ? { nextPrqDate: pick("nextPrqDate") } : {}),
  };
}

function citedPagesFromComment(content: string): ElrCitedPage[] {
  const payload = parseAiFixCommentContent(content);
  return (payload.evidenceSources ?? []).map((source) => ({
    filename: source.filename,
    pageNumber: source.pageNumber,
    text: source.quote,
  }));
}

export function flattenFieldText(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return value.map(flattenFieldText).filter(Boolean).join(" ");
  }
  if (!isRecord(value)) return "";
  if (typeof value.text === "string") return value.text;
  if (Array.isArray(value.content)) return flattenFieldText(value.content);
  return Object.values(value).map(flattenFieldText).filter(Boolean).join(" ");
}

export function fieldTextFromSection(
  sectionContent: unknown,
  targetField: string
): string {
  if (!isRecord(sectionContent)) return flattenFieldText(sectionContent);
  if (targetField && targetField in sectionContent) {
    return flattenFieldText(sectionContent[targetField]);
  }
  return flattenFieldText(sectionContent);
}

async function ensureDataset(
  client: LangfuseClient,
  name: string,
  slice: ElrSliceName,
  tenant: string
): Promise<void> {
  if (ensuredDatasets.has(name)) return;
  const base = DATASET_DESCRIPTIONS[slice] ?? name;
  try {
    await client.api.datasets.create({
      name,
      description: `${base} Tenant ${tenant} only — do not mix packs.`,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (!/already exists|409|conflict/i.test(message)) throw err;
  }
  ensuredDatasets.add(name);
}

export type ElrCaptureItem = {
  /** Tenant-scoped Langfuse name, e.g. `elr-date-selection-mj`. */
  datasetName: string;
  suggestionId: string;
  input: ElrEvalItemInput;
  metadata: ElrEvalItemMetadata;
  sourceTraceId?: string;
};

export function buildCaptureItem(input: {
  draft: ElrExtractedDraft;
  userRequest: string;
  citedPageEvidence: ElrCitedPage[];
  titlePageDates: ElrTitlePageDates;
  modelOutput: string;
  documentType: string;
  modelId?: string;
  promptVersion?: string;
  documentNo?: string;
  reportId: string;
  chatSessionId?: string;
  chatMessageId?: string;
  captureReason: ElrCaptureReason;
  traceId?: string;
  suggestionKind?: string;
  actorUserId?: string;
  capturedAt?: string;
  tenant?: string;
  knownNames?: readonly string[];
  /** Live field after a human edit. Redacted onto metadata.editedText. */
  editedText?: string;
}): ElrCaptureItem {
  const redacted = redactElrValue(
    {
      userRequest: input.userRequest,
      citedPageEvidence: input.citedPageEvidence,
      titlePageDates: input.titlePageDates,
      modelOutput: input.modelOutput,
      ...(input.editedText != null && input.editedText.trim()
        ? { editedText: input.editedText }
        : {}),
    },
    { knownNames: input.knownNames }
  ) as {
    userRequest: string;
    citedPageEvidence: ElrCitedPage[];
    titlePageDates: ElrTitlePageDates;
    modelOutput: string;
    editedText?: string;
  };

  const tenant = input.tenant ?? tenantIdFromEnv();
  const slice = datasetForDraft(input.draft);
  return {
    datasetName: elrDatasetNameForTenant(slice, tenant),
    suggestionId: input.draft.suggestionId,
    input: {
      userRequest: redacted.userRequest,
      section: input.draft.section,
      targetField: input.draft.targetField,
      citedPageEvidence: redacted.citedPageEvidence,
      titlePageDates: redacted.titlePageDates,
    },
    metadata: {
      modelOutput: redacted.modelOutput,
      ...(redacted.editedText ? { editedText: redacted.editedText } : {}),
      tenant,
      capturedAt: input.capturedAt ?? new Date().toISOString(),
      documentType: input.documentType,
      section: input.draft.section,
      targetField: input.draft.targetField,
      draftKind: input.draft.kind,
      slice,
      suggestionKind: input.suggestionKind,
      decision: input.captureReason,
      actorUserId: input.actorUserId,
      modelId: input.modelId,
      promptVersion: input.promptVersion,
      documentNo: input.documentNo,
      reportId: input.reportId,
      chatSessionId: input.chatSessionId,
      chatMessageId: input.chatMessageId,
      suggestionId: input.draft.suggestionId,
      outcome: input.captureReason,
      captureReason: input.captureReason,
      reviewStatus: "unreviewed",
      traceId: input.traceId,
    },
    sourceTraceId: input.traceId,
  };
}

export type ProducerCaptureFields = {
  traceId?: string;
  chatSessionId?: string;
  chatMessageId?: string;
  modelId?: string;
  promptVersion?: string;
};

/**
 * Overlay producing-turn ids onto a planned item. Section autosave has no
 * chat session on the request — without this, `chatSessionId` is the report
 * id and `sourceTraceId` / `modelId` stay empty.
 */
export function applyProducerToCaptureItem(
  item: ElrCaptureItem,
  producer: ProducerCaptureFields
): ElrCaptureItem {
  return {
    ...item,
    sourceTraceId: producer.traceId ?? item.sourceTraceId,
    metadata: {
      ...item.metadata,
      ...(producer.traceId ? { traceId: producer.traceId } : {}),
      ...(producer.chatSessionId
        ? { chatSessionId: producer.chatSessionId }
        : {}),
      ...(producer.chatMessageId
        ? { chatMessageId: producer.chatMessageId }
        : {}),
      ...(producer.modelId ? { modelId: producer.modelId } : {}),
      ...(producer.promptVersion
        ? { promptVersion: producer.promptVersion }
        : {}),
    },
  };
}

export function sectionSaveCaptureFingerprint(
  items: readonly ElrCaptureItem[]
): string {
  return items
    .map((item) =>
      [
        item.suggestionId,
        item.metadata.captureReason,
        item.metadata.modelOutput ?? "",
        item.metadata.editedText ?? "",
      ].join("\0")
    )
    .toSorted()
    .join("\n");
}

/**
 * Overlay producing-turn ids from one in-memory assistant-turn list. Section
 * save loads that list once; it does not query per suggestion.
 */
export function applyProducersFromTurns(
  items: ElrCaptureItem[],
  turns: readonly ChatAssistantTurnLookup[],
  reportId: string
): ElrCaptureItem[] {
  return items.map((item) => {
    const producer = latestProducerFromTurns(turns, item.suggestionId);
    const target = scoreTargetFromProducer({
      suggestionId: item.suggestionId,
      reportId,
      producer,
    });
    return applyProducerToCaptureItem(item, {
      traceId: target.traceId,
      chatSessionId: target.sessionId,
      chatMessageId: target.chatMessageId,
      modelId: modelIdFromMetadata(producer?.metadata),
      promptVersion: promptVersionFromMetadata(producer?.metadata),
    });
  });
}

function appliedBaselineText(commentContent: string): string {
  const payload = parseAiFixCommentContent(commentContent);
  if (payload.suggestionIntent === undefined) return "";
  return flattenFieldText(payload.suggestionIntent).trim();
}

export async function upsertElrDatasetItem(
  item: ElrCaptureItem
): Promise<"written" | "skipped"> {
  const client = getClient();
  if (!client) return "skipped";
  await ensureDataset(
    client,
    item.datasetName,
    item.metadata.slice,
    item.metadata.tenant
  );
  await client.dataset.createItem({
    datasetName: item.datasetName,
    id: item.suggestionId,
    input: item.input,
    metadata: item.metadata,
    sourceTraceId: item.sourceTraceId,
  });
  await client.flush();
  return "written";
}

export type CaptureTurnParams = {
  documentType: string;
  reportId: string;
  documentNo?: string | null;
  reportMetadata?: unknown;
  sessionId: string;
  chatMessageId?: string;
  traceId?: string;
  userRequest: string;
  parts: unknown;
  modelId?: string;
  promptVersion?: string;
  comments: Array<{
    id: string;
    section: string | null;
    contentPath: string | null;
    content: string;
    status: string;
    kind: string;
  }>;
  sections: Partial<Record<string, unknown>>;
  knownNames?: readonly string[];
  actorUserId?: string;
  capturedAt?: string;
  tenant?: string;
};

function commentById(
  comments: CaptureTurnParams["comments"],
  id: string
): CaptureTurnParams["comments"][number] | undefined {
  return comments.find((row) => row.id === id);
}

function shouldCaptureFieldEdit(
  comment: CaptureTurnParams["comments"][number],
  fieldText: string,
  draftText: string
): boolean {
  if (comment.status === "open") {
    return isHeavyEdit(draftText, fieldText);
  }
  if (comment.status !== "resolved") return false;
  const baseline = appliedBaselineText(comment.content);
  if (baseline) return isEditedAfterApply(baseline, fieldText);
  return isHeavyEdit(draftText, fieldText);
}

export function planTurnCaptures(
  params: CaptureTurnParams,
  options?: { sampleRate?: number }
): ElrCaptureItem[] {
  const sampleRate = options?.sampleRate ?? elrDatasetSampleRate();
  const titlePageDates = titlePageDatesFromMetadata(params.reportMetadata);
  const thisTurn = extractDraftsFromChatParts(params.parts);
  const thisTurnIds = new Set(thisTurn.map((draft) => draft.suggestionId));
  const items: ElrCaptureItem[] = [];

  for (const draft of thisTurn) {
    const comment = commentById(params.comments, draft.suggestionId);
    const modelOutput = comment
      ? draftTextFromCommentContent(comment.content) || draft.text
      : draft.text;
    const sampled = sampleById(draft.suggestionId, sampleRate);
    if (!sampled) continue;
    items.push(
      buildCaptureItem({
        draft: {
          ...draft,
          text: modelOutput,
        },
        userRequest: params.userRequest,
        citedPageEvidence: comment
          ? citedPagesFromComment(comment.content)
          : [],
        titlePageDates,
        modelOutput,
        documentType: params.documentType,
        modelId: params.modelId,
        promptVersion: params.promptVersion,
        documentNo: params.documentNo ?? undefined,
        reportId: params.reportId,
        chatSessionId: params.sessionId,
        chatMessageId: params.chatMessageId,
        captureReason: "sampled",
        traceId: params.traceId,
        suggestionKind: comment?.kind,
        actorUserId: params.actorUserId,
        capturedAt: params.capturedAt,
        tenant: params.tenant,
        knownNames: params.knownNames,
      })
    );
  }

  for (const comment of params.comments) {
    if (thisTurnIds.has(comment.id)) continue;
    if (!comment.kind.startsWith("ai_")) continue;
    const draftText = draftTextFromCommentContent(comment.content);
    if (!draftText) continue;
    const fieldText = fieldTextFromSection(
      params.sections[comment.section ?? ""],
      comment.contentPath ?? ""
    );
    if (!shouldCaptureFieldEdit(comment, fieldText, draftText)) continue;
    const draft: ElrExtractedDraft = {
      suggestionId: comment.id,
      section: comment.section ?? "",
      targetField: comment.contentPath ?? "",
      kind: comment.contentPath === "table" ? "table" : "narrative",
      text: draftText,
    };
    items.push(
      buildCaptureItem({
        draft,
        userRequest: params.userRequest,
        citedPageEvidence: citedPagesFromComment(comment.content),
        titlePageDates,
        modelOutput: draftText,
        editedText: fieldText,
        documentType: params.documentType,
        modelId: params.modelId,
        promptVersion: params.promptVersion,
        documentNo: params.documentNo ?? undefined,
        reportId: params.reportId,
        chatSessionId: params.sessionId,
        chatMessageId: params.chatMessageId,
        captureReason: "heavily_edited",
        traceId: params.traceId,
        suggestionKind: comment.kind,
        actorUserId: params.actorUserId,
        capturedAt: params.capturedAt,
        tenant: params.tenant,
        knownNames: params.knownNames,
      })
    );
  }

  return items;
}

/**
 * Section autosave planner: only comments and content for `section`. Sample
 * rate is 0 so this path never copies an unedited draft.
 */
export function planSectionSaveCaptures(params: {
  documentType: string;
  reportId: string;
  documentNo?: string | null;
  reportMetadata?: unknown;
  section: string;
  sectionContent: unknown;
  comments: CaptureTurnParams["comments"];
  knownNames?: readonly string[];
  actorUserId?: string;
  capturedAt?: string;
  tenant?: string;
}): ElrCaptureItem[] {
  return planTurnCaptures(
    {
      documentType: params.documentType,
      reportId: params.reportId,
      documentNo: params.documentNo,
      reportMetadata: params.reportMetadata,
      sessionId: params.reportId,
      userRequest: "",
      parts: [],
      comments: params.comments.filter(
        (comment) => comment.section === params.section
      ),
      sections: { [params.section]: params.sectionContent },
      knownNames: params.knownNames,
      actorUserId: params.actorUserId,
      capturedAt: params.capturedAt,
      tenant: params.tenant,
    },
    { sampleRate: 0 }
  );
}

export async function captureElrChatTurn(
  params: CaptureTurnParams
): Promise<void> {
  try {
    const items = planTurnCaptures(params);
    for (const item of items) {
      await upsertElrDatasetItem(item);
    }
  } catch (err) {
    console.error("elr-eval: capture chat turn failed", err);
  }
}

export type CaptureOutcomeParams = {
  documentType: string;
  reportId: string;
  documentNo?: string | null;
  reportMetadata?: unknown;
  suggestionId: string;
  section?: string | null;
  contentPath?: string | null;
  commentContent: string;
  decision: "accepted" | "dismissed";
  resolutionContent?: string;
  userRequest?: string;
  modelId?: string;
  promptVersion?: string;
  chatSessionId?: string;
  chatMessageId?: string;
  traceId?: string;
  suggestionKind?: string;
  actorUserId?: string;
  capturedAt?: string;
  tenant?: string;
  knownNames?: readonly string[];
};

export function planOutcomeCapture(
  params: CaptureOutcomeParams
): ElrCaptureItem | null {
  if (
    params.decision === "dismissed" &&
    isNonUserDismissal(params.resolutionContent ?? params.commentContent)
  ) {
    return null;
  }
  const draftText = draftTextFromCommentContent(params.commentContent);
  const draft: ElrExtractedDraft = {
    suggestionId: params.suggestionId,
    section: params.section ?? "",
    targetField: params.contentPath ?? "",
    kind:
      params.contentPath === "table"
        ? "table"
        : params.section === "identity"
          ? "identity"
          : "narrative",
    text: draftText,
  };
  return buildCaptureItem({
    draft,
    userRequest: params.userRequest ?? "",
    citedPageEvidence: citedPagesFromComment(params.commentContent),
    titlePageDates: titlePageDatesFromMetadata(params.reportMetadata),
    modelOutput: draftText,
    documentType: params.documentType,
    modelId: params.modelId,
    promptVersion: params.promptVersion,
    documentNo: params.documentNo ?? undefined,
    reportId: params.reportId,
    chatSessionId: params.chatSessionId,
    chatMessageId: params.chatMessageId,
    captureReason: params.decision,
    traceId: params.traceId,
    suggestionKind: params.suggestionKind,
    actorUserId: params.actorUserId,
    capturedAt: params.capturedAt,
    tenant: params.tenant,
    knownNames: params.knownNames,
  });
}

export async function captureElrSuggestionOutcome(
  params: CaptureOutcomeParams
): Promise<void> {
  try {
    const item = planOutcomeCapture(params);
    if (!item) return;
    await upsertElrDatasetItem(item);
  } catch (err) {
    console.error("elr-eval: capture suggestion outcome failed", err);
  }
}
