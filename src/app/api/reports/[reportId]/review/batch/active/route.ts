import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { requireReportAccess } from "@/lib/reports/require-report-access";
import {
  getActiveBatchForReport,
  getBatchStatus,
} from "@/lib/review/review-batch-persist";
import { observeRouteHandler } from "@/lib/observability/langfuse";

export const GET = observeRouteHandler(
  "report-review-active-batch",
  handleGet
);

async function handleGet(
  _req: Request,
  { params }: { params: Promise<{ reportId: string }> }
) {
  const user = await getCurrentUser();
  const { reportId } = await params;
  const access = await requireReportAccess(reportId, user);
  if (!access.ok) {
    return NextResponse.json({ error: access.error }, { status: access.status });
  }

  const batchId = await getActiveBatchForReport(reportId);
  if (!batchId) {
    return NextResponse.json({ activeBatch: null });
  }

  const batch = await getBatchStatus(batchId);
  if (!batch || (batch.status !== "pending" && batch.status !== "running")) {
    return NextResponse.json({ activeBatch: null });
  }

  return NextResponse.json({
    activeBatch: {
      batchId,
      status: batch.status,
      totalChecks: batch.totalChecks,
      finishedChecks: batch.finishedChecks,
      pendingCheckIds: batch.pendingCheckIds,
      completedCheckIds: batch.completedCheckIds,
      failedCheckIds: batch.failedCheckIds,
      skippedCheckIds: batch.skippedCheckIds,
      progress:
        batch.totalChecks > 0
          ? Math.round((batch.finishedChecks / batch.totalChecks) * 100)
          : 100,
    },
  });
}
