/**
 * Starts the durable review checks workflow.
 * Pattern follows start-ingest.ts: prefer workflow, fall back to inline.
 */
import { after } from "next/server";
import { start } from "workflow/api";
import { checkById, checksForDocumentType } from "./catalog";
import { reviewContentHash } from "./content-hash";
import { latestRunsByCheck } from "./persist";
import { shouldSkipFreshCheck } from "./run-checks";
import {
  createReviewBatch,
  getActiveBatchForReport,
} from "./review-batch-persist";
import {
  REVIEW_CITATION_PROMPT_VERSION,
  REVIEW_FDA_PROMPT_VERSION,
  REVIEW_WRITING_PROMPT_VERSION,
} from "./prompts";
import { reviewChecksWorkflow } from "@/workflows/review-checks";
import { runReviewChecks } from "./run-checks";
import type { ReportWithManagers } from "@/lib/reports/require-report-access";
import type { WorkspaceUser } from "@/lib/auth/workspace-user";
import type { ReviewCheckId } from "./types";

function saltForCheck(checkId: string): string {
  if (checkId.startsWith("fda.")) return REVIEW_FDA_PROMPT_VERSION;
  if (checkId.startsWith("citations.")) return REVIEW_CITATION_PROMPT_VERSION;
  if (checkId.startsWith("writing.")) return REVIEW_WRITING_PROMPT_VERSION;
  return "report-v3";
}

export type StartReviewResult = {
  batchId: string;
  mode: "workflow" | "inline";
  totalChecks: number;
  skippedChecks: number;
};

type StartReviewInput = {
  report: ReportWithManagers;
  user: WorkspaceUser;
  checkIds: ReviewCheckId[];
};

/**
 * Resolves whether to use durable workflow or inline execution.
 * Workflow is preferred but falls back to inline if workflow start fails.
 */
function resolveReviewExecutionMode(): "workflow" | "inline" {
  // Check if we should force inline mode (for testing or when workflows are disabled)
  if (process.env.REVIEW_EXECUTION_MODE === "inline") return "inline";
  if (process.env.ALLOW_TEST_STUB_REVIEW === "true") return "inline";
  
  // Default to workflow mode
  return "workflow";
}

/**
 * Starts review checks, either via durable workflow or inline execution.
 * Returns immediately with a batch ID for status polling.
 */
export async function startReviewChecks(
  input: StartReviewInput
): Promise<StartReviewResult> {
  const { report, user, checkIds } = input;
  const documentType = report.documentType;

  // Check if there's already an active batch for this report
  const existingBatch = await getActiveBatchForReport(report.id);
  if (existingBatch) {
    // Return the existing batch ID - let the caller handle concurrent runs
    return {
      batchId: existingBatch,
      mode: "workflow",
      totalChecks: 0,
      skippedChecks: 0,
    };
  }

  // Load section content for freshness checking
  const { db } = await import("@/db");
  const { reportSections } = await import("@/db/schema");
  const { eq } = await import("drizzle-orm");
  const { mergeSectionForType } = await import("@/lib/document-types");
  const sectionRows = await db
    .select()
    .from(reportSections)
    .where(eq(reportSections.reportId, report.id));

  const sections: Record<string, unknown> = {};
  for (const row of sectionRows) {
    sections[row.section] = mergeSectionForType(
      documentType as never,
      row.section,
      row.content
    );
  }

  // Determine which checks need to run vs skip (freshness check)
  const latest = await latestRunsByCheck(report.id);
  const pending: ReviewCheckId[] = [];
  const skipped: ReviewCheckId[] = [];

  for (const checkId of checkIds) {
    const def = checkById(documentType as never, checkId);
    if (!def || def.kind !== "run" || !def.run) continue;

    const contentHash = reviewContentHash(sections, saltForCheck(checkId));
    if (shouldSkipFreshCheck({ latest: latest.get(checkId), contentHash })) {
      skipped.push(checkId);
    } else {
      pending.push(checkId);
    }
  }

  // Create the batch record
  const batchId = await createReviewBatch({
    reportId: report.id,
    requestedCheckIds: checkIds,
    pendingCheckIds: pending,
    skippedCheckIds: skipped,
    createdBy: user.id,
  });

  if (pending.length === 0) {
    // All checks are fresh - mark batch as completed immediately
    const { finishBatch } = await import("./review-batch-persist");
    await finishBatch(batchId, "completed");
    return {
      batchId,
      mode: "inline",
      totalChecks: 0,
      skippedChecks: skipped.length,
    };
  }

  const mode = resolveReviewExecutionMode();

  if (mode === "workflow") {
    try {
      await start(reviewChecksWorkflow, [
        {
          batchId,
          reportId: report.id,
          userId: user.id,
          pendingCheckIds: pending,
        },
      ]);
      return {
        batchId,
        mode: "workflow",
        totalChecks: pending.length,
        skippedChecks: skipped.length,
      };
    } catch (error) {
      console.error(
        "[review-workflow] workflow start failed; falling back to inline",
        { reportId: report.id, error }
      );
      // Fall through to inline mode
    }
  }

  // Inline mode: schedule via after() and return immediately
  scheduleInlineReview({
    batchId,
    report,
    user,
    checkIds: pending,
  });

  return {
    batchId,
    mode: "inline",
    totalChecks: pending.length,
    skippedChecks: skipped.length,
  };
}

function scheduleInlineReview(input: {
  batchId: string;
  report: ReportWithManagers;
  user: WorkspaceUser;
  checkIds: ReviewCheckId[];
}): void {
  after(async () => {
    const { markBatchRunning, markBatchCheckCompleted, markBatchCheckFailed, finishBatch } =
      await import("./review-batch-persist");

    try {
      await markBatchRunning(input.batchId);

      const result = await runReviewChecks({
        report: input.report,
        user: input.user,
        checkIds: input.checkIds,
      });

      // Update batch with results
      for (const checkId of result.ran) {
        await markBatchCheckCompleted(input.batchId, checkId);
      }
      for (const checkId of result.failed) {
        await markBatchCheckFailed(input.batchId, checkId);
      }

      await finishBatch(input.batchId, "completed");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Review batch failed";
      console.error("[review-inline] batch failed", { batchId: input.batchId, error: err });
      await finishBatch(input.batchId, "failed", message);
    }
  });
}

/**
 * Get all check IDs for a document type.
 */
export function allCheckIdsForDocumentType(documentType: string): ReviewCheckId[] {
  return checksForDocumentType(documentType as never).map((c) => c.id);
}
