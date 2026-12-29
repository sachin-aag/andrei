import { and, eq, sql } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";
import { db } from "@/db";
import { reviewBatches } from "@/db/schema";
import type { ReviewBatchStatus } from "./review-batch-types";

export async function createReviewBatch(args: {
  reportId: string;
  requestedCheckIds: string[];
  pendingCheckIds: string[];
  skippedCheckIds: string[];
  createdBy: string | null;
}): Promise<string> {
  const id = createId();
  await db.insert(reviewBatches).values({
    id,
    reportId: args.reportId,
    status: "pending",
    requestedCheckIds: args.requestedCheckIds,
    pendingCheckIds: args.pendingCheckIds,
    completedCheckIds: [],
    failedCheckIds: [],
    skippedCheckIds: args.skippedCheckIds,
    totalChecks: args.pendingCheckIds.length,
    finishedChecks: 0,
    createdBy: args.createdBy,
  });
  return id;
}

export async function markBatchRunning(batchId: string): Promise<void> {
  await db
    .update(reviewBatches)
    .set({ status: "running", startedAt: new Date() })
    .where(eq(reviewBatches.id, batchId));
}

export async function markBatchCheckCompleted(
  batchId: string,
  checkId: string
): Promise<void> {
  await db
    .update(reviewBatches)
    .set({
      completedCheckIds: sql`${reviewBatches.completedCheckIds} || ${JSON.stringify([checkId])}::jsonb`,
      finishedChecks: sql`${reviewBatches.finishedChecks} + 1`,
    })
    .where(eq(reviewBatches.id, batchId));
}

export async function markBatchCheckFailed(
  batchId: string,
  checkId: string
): Promise<void> {
  await db
    .update(reviewBatches)
    .set({
      failedCheckIds: sql`${reviewBatches.failedCheckIds} || ${JSON.stringify([checkId])}::jsonb`,
      finishedChecks: sql`${reviewBatches.finishedChecks} + 1`,
    })
    .where(eq(reviewBatches.id, batchId));
}

export async function finishBatch(
  batchId: string,
  status: "completed" | "failed",
  error?: string
): Promise<void> {
  await db
    .update(reviewBatches)
    .set({
      status,
      error: error ?? null,
      finishedAt: new Date(),
    })
    .where(eq(reviewBatches.id, batchId));
}

export async function getBatchStatus(batchId: string): Promise<{
  status: ReviewBatchStatus;
  totalChecks: number;
  finishedChecks: number;
  pendingCheckIds: string[];
  completedCheckIds: string[];
  failedCheckIds: string[];
  skippedCheckIds: string[];
  error: string | null;
} | null> {
  const [row] = await db
    .select({
      status: reviewBatches.status,
      totalChecks: reviewBatches.totalChecks,
      finishedChecks: reviewBatches.finishedChecks,
      pendingCheckIds: reviewBatches.pendingCheckIds,
      completedCheckIds: reviewBatches.completedCheckIds,
      failedCheckIds: reviewBatches.failedCheckIds,
      skippedCheckIds: reviewBatches.skippedCheckIds,
      error: reviewBatches.error,
    })
    .from(reviewBatches)
    .where(eq(reviewBatches.id, batchId))
    .limit(1);
  return row ?? null;
}

export async function getActiveBatchForReport(
  reportId: string
): Promise<string | null> {
  const [row] = await db
    .select({ id: reviewBatches.id })
    .from(reviewBatches)
    .where(
      and(
        eq(reviewBatches.reportId, reportId),
        sql`${reviewBatches.status} IN ('pending', 'running')`
      )
    )
    .orderBy(sql`${reviewBatches.createdAt} DESC`)
    .limit(1);
  return row?.id ?? null;
}
