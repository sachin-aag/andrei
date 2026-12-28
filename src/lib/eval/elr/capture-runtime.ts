/**
 * DB-backed draft capture helpers. Kept off the pure `capture.ts` planner so
 * unit tests do not load Postgres. Capture is always on for every document
 * type when Langfuse keys exist.
 */

import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { comments, reportSections } from "@/db/schema";
import { isLangfuseEnabled } from "@/lib/observability/langfuse";
import {
  applyProducersFromTurns,
  captureElrChatTurn,
  planSectionSaveCaptures,
  sectionSaveCaptureFingerprint,
  upsertElrDatasetItem,
} from "./capture";
import { listAssistantTurnsForReport } from "./producer";
import {
  recordSectionSaveCapture,
  shouldSkipSectionSaveCapture,
  type SectionSaveCaptureFlush,
} from "./section-save-throttle";

type CaptureComments = Array<{
  id: string;
  section: string | null;
  contentPath: string | null;
  content: string;
  status: string;
  kind: string;
}>;

const captureCommentColumns = {
  id: comments.id,
  section: comments.section,
  contentPath: comments.contentPath,
  content: comments.content,
  status: comments.status,
  kind: comments.kind,
} as const;

async function loadElrCaptureContext(reportId: string): Promise<{
  comments: CaptureComments;
  sections: Partial<Record<string, unknown>>;
}> {
  const [commentRows, sectionRows] = await Promise.all([
    db
      .select(captureCommentColumns)
      .from(comments)
      .where(eq(comments.reportId, reportId)),
    db
      .select({
        section: reportSections.section,
        content: reportSections.content,
      })
      .from(reportSections)
      .where(eq(reportSections.reportId, reportId)),
  ]);
  const sections: Partial<Record<string, unknown>> = {};
  for (const row of sectionRows) {
    sections[row.section] = row.content;
  }
  return { comments: commentRows, sections };
}

async function loadSectionCaptureComments(
  reportId: string,
  section: string
): Promise<CaptureComments> {
  return db
    .select(captureCommentColumns)
    .from(comments)
    .where(and(eq(comments.reportId, reportId), eq(comments.section, section)));
}

export async function captureElrChatTurnFromDb(params: {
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
}): Promise<void> {
  try {
    if (!isLangfuseEnabled()) return;
    const loaded = await loadElrCaptureContext(params.reportId);
    await captureElrChatTurn({
      ...params,
      comments: loaded.comments,
      sections: loaded.sections,
    });
  } catch (err) {
    console.error("elr-eval: capture chat turn from db failed", err);
  }
}

/**
 * Section autosave: capture open AI drafts that the live field no longer
 * contains, and resolved drafts whose live field diverged after Apply.
 * Scoped to `params.section` only. Sample rate is 0 so this path never copies
 * an unedited draft. Producers come from one assistant-turn lookup, matched
 * in memory. PATCH coalesces; POST (sendBeacon) flushes a changed payload.
 */
export async function captureElrSectionSave(params: {
  documentType: string;
  reportId: string;
  documentNo?: string | null;
  reportMetadata?: unknown;
  section: string;
  sectionContent: unknown;
  flush?: SectionSaveCaptureFlush;
}): Promise<void> {
  try {
    if (!isLangfuseEnabled()) return;
    const commentsForSection = await loadSectionCaptureComments(
      params.reportId,
      params.section
    );
    const items = planSectionSaveCaptures({
      documentType: params.documentType,
      reportId: params.reportId,
      documentNo: params.documentNo,
      reportMetadata: params.reportMetadata,
      section: params.section,
      sectionContent: params.sectionContent,
      comments: commentsForSection,
    });
    if (items.length === 0) return;
    const fingerprint = sectionSaveCaptureFingerprint(items);
    const flush = params.flush ?? "coalesced";
    if (
      shouldSkipSectionSaveCapture({
        reportId: params.reportId,
        section: params.section,
        fingerprint,
        flush,
      })
    ) {
      return;
    }
    const turns = await listAssistantTurnsForReport({
      reportId: params.reportId,
    });
    const enriched = applyProducersFromTurns(items, turns, params.reportId);
    for (const item of enriched) {
      await upsertElrDatasetItem(item);
    }
    recordSectionSaveCapture({
      reportId: params.reportId,
      section: params.section,
      fingerprint,
    });
  } catch (err) {
    console.error("elr-eval: capture section save failed", err);
  }
}
