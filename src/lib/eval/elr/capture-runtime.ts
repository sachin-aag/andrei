/**
 * DB-backed ELR capture helpers. Kept off the pure `capture.ts` planner so
 * unit tests do not load Postgres. Capture stays off unless
 * `ELR_DATASET_CAPTURE` is set.
 */

import { eq } from "drizzle-orm";
import { db } from "@/db";
import { comments, reportSections } from "@/db/schema";
import {
  captureElrChatTurn,
  planTurnCaptures,
  upsertElrDatasetItem,
} from "./capture";
import { isElrDatasetCaptureEnabled } from "./env";
import { ELR_DOCUMENT_TYPE } from "./types";

type CaptureComments = Array<{
  id: string;
  section: string | null;
  contentPath: string | null;
  content: string;
  status: string;
  kind: string;
}>;

async function loadElrCaptureContext(reportId: string): Promise<{
  comments: CaptureComments;
  sections: Partial<Record<string, unknown>>;
}> {
  const [commentRows, sectionRows] = await Promise.all([
    db
      .select({
        id: comments.id,
        section: comments.section,
        contentPath: comments.contentPath,
        content: comments.content,
        status: comments.status,
        kind: comments.kind,
      })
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
    if (!isElrDatasetCaptureEnabled()) return;
    if (params.documentType !== ELR_DOCUMENT_TYPE) return;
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
 * contains. Sample rate is 0 so this path never copies an unedited draft.
 */
export async function captureElrSectionSave(params: {
  documentType: string;
  reportId: string;
  documentNo?: string | null;
  reportMetadata?: unknown;
  section: string;
  sectionContent: unknown;
}): Promise<void> {
  try {
    if (!isElrDatasetCaptureEnabled()) return;
    if (params.documentType !== ELR_DOCUMENT_TYPE) return;
    const loaded = await loadElrCaptureContext(params.reportId);
    const items = planTurnCaptures(
      {
        documentType: params.documentType,
        reportId: params.reportId,
        documentNo: params.documentNo,
        reportMetadata: params.reportMetadata,
        sessionId: params.reportId,
        userRequest: "",
        parts: [],
        comments: loaded.comments,
        sections: {
          ...loaded.sections,
          [params.section]: params.sectionContent,
        },
      },
      { sampleRate: 0 }
    );
    for (const item of items) {
      await upsertElrDatasetItem(item);
    }
  } catch (err) {
    console.error("elr-eval: capture section save failed", err);
  }
}
