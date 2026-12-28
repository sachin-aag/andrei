import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { requireReportAccess } from "@/lib/reports/require-report-access";
import { getBatchStatus } from "@/lib/review/review-batch-persist";
import {
  loadReviewRunContext,
  buildReviewSnapshot,
} from "@/lib/review/server";
import { observeRouteHandler } from "@/lib/observability/langfuse";

export const GET = observeRouteHandler("report-review-batch-status", handleGet);

async function handleGet(
  _req: Request,
  { params }: { params: Promise<{ reportId: string; batchId: string }> }
) {
  const user = await getCurrentUser();
  const { reportId, batchId } = await params;
  const access = await requireReportAccess(reportId, user);
  if (!access.ok) {
    return NextResponse.json({ error: access.error }, { status: access.status });
  }

  const batch = await getBatchStatus(batchId);
  if (!batch) {
    return NextResponse.json({ error: "Batch not found" }, { status: 404 });
  }

  // If the batch is still running, return progress and partial snapshot
  if (batch.status === "pending" || batch.status === "running") {
    // Load current snapshot so UI can show incremental progress
    const ctx = await loadReviewRunContext({
      report: access.report,
      user: access.user,
    });
    const snapshot = await buildReviewSnapshot(ctx);

    return NextResponse.json({
      batchId,
      status: batch.status,
      totalChecks: batch.totalChecks,
      finishedChecks: batch.finishedChecks,
      pendingCheckIds: batch.pendingCheckIds,
      completedCheckIds: batch.completedCheckIds,
      failedCheckIds: batch.failedCheckIds,
      skippedCheckIds: batch.skippedCheckIds,
      progress: batch.totalChecks > 0
        ? Math.round((batch.finishedChecks / batch.totalChecks) * 100)
        : 100,
      ...snapshot,
      comments: ctx.comments,
      evaluations: ctx.evaluations,
    });
  }

  // Batch is complete - return full snapshot
  const ctx = await loadReviewRunContext({
    report: access.report,
    user: access.user,
  });
  const snapshot = await buildReviewSnapshot(ctx);

  return NextResponse.json({
    batchId,
    status: batch.status,
    totalChecks: batch.totalChecks,
    finishedChecks: batch.finishedChecks,
    completedCheckIds: batch.completedCheckIds,
    failedCheckIds: batch.failedCheckIds,
    skippedCheckIds: batch.skippedCheckIds,
    error: batch.error,
    progress: 100,
    ...snapshot,
    comments: ctx.comments,
    evaluations: ctx.evaluations,
  });
}
