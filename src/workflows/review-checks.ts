/**
 * Durable workflow for executing review checks. Survives serverless timeouts
 * and restarts by persisting progress after each check.
 *
 * Pattern follows document-ingest.ts: `"use workflow"` at entry, `"use step"`
 * for each isolated execution unit.
 */
import {
  executeSingleCheck,
  executeFdaSectionChecks,
  fdaCriteriaToRun,
  groupFdaCriteriaByTargetSection,
} from "@/lib/review/execute-review-check";
import { loadReviewRunContext } from "@/lib/review/run-checks";
import {
  finishBatch,
  markBatchCheckCompleted,
  markBatchCheckFailed,
  markBatchRunning,
} from "@/lib/review/review-batch-persist";
import { partitionChecksBySpeed } from "@/lib/review/review-batch-types";
import type { ReviewCheckId, ReviewRunContext } from "@/lib/review/types";

/** Workflow concurrency for slow (LLM) checks. */
const SLOW_CHECK_CONCURRENCY = 3;

type WorkflowInput = {
  batchId: string;
  reportId: string;
  userId: string;
  pendingCheckIds: string[];
};

/**
 * Entry point for the durable review checks workflow.
 * Orchestrates execution of fast (deterministic) and slow (LLM) checks.
 */
export async function reviewChecksWorkflow(input: WorkflowInput): Promise<void> {
  "use workflow";

  const { batchId, reportId, userId, pendingCheckIds } = input;

  // Mark batch as running
  await markBatchRunningStep(batchId);

  // Partition checks by speed
  const { fast, slow } = partitionChecksBySpeed(pendingCheckIds);

  // Run fast checks first (in parallel, they're deterministic)
  if (fast.length > 0) {
    await runFastChecksStep(batchId, reportId, userId, fast);
  }

  // Run slow checks (with controlled concurrency)
  if (slow.length > 0) {
    // Separate FDA checks (batched by section) from other slow checks
    const fdaCheckIds = slow.filter((id) => id.startsWith("fda."));
    const otherSlowCheckIds = slow.filter((id) => !id.startsWith("fda."));

    // Run non-FDA slow checks in batches
    for (let i = 0; i < otherSlowCheckIds.length; i += SLOW_CHECK_CONCURRENCY) {
      const batch = otherSlowCheckIds.slice(i, i + SLOW_CHECK_CONCURRENCY);
      await runSlowChecksBatchStep(batchId, reportId, userId, batch);
    }

    // Run FDA checks grouped by section
    if (fdaCheckIds.length > 0) {
      await runFdaChecksStep(batchId, reportId, userId, fdaCheckIds);
    }
  }

  // Mark batch as completed
  await finishBatchStep(batchId, "completed");
}

async function markBatchRunningStep(batchId: string): Promise<void> {
  "use step";
  await markBatchRunning(batchId);
}

async function runFastChecksStep(
  batchId: string,
  reportId: string,
  userId: string,
  checkIds: string[]
): Promise<void> {
  "use step";

  const ctx = await loadContextForStep(reportId, userId);
  if (!ctx) {
    for (const checkId of checkIds) {
      await markBatchCheckFailed(batchId, checkId);
    }
    return;
  }

  // Run all fast checks in parallel (they're deterministic, no concurrency limits)
  const results = await Promise.all(
    checkIds.map((checkId) =>
      executeSingleCheck(ctx, checkId as ReviewCheckId)
        .then((result) => ({ checkId, result }))
        .catch((err) => ({
          checkId,
          result: {
            checkId,
            outcome: "failed" as const,
            error: err instanceof Error ? err.message : "Unknown error",
          },
        }))
    )
  );

  // Update batch status for each check
  for (const { checkId, result } of results) {
    if (result.outcome === "ran") {
      await markBatchCheckCompleted(batchId, checkId);
    } else {
      await markBatchCheckFailed(batchId, checkId);
    }
  }
}

async function runSlowChecksBatchStep(
  batchId: string,
  reportId: string,
  userId: string,
  checkIds: string[]
): Promise<void> {
  "use step";

  const ctx = await loadContextForStep(reportId, userId);
  if (!ctx) {
    for (const checkId of checkIds) {
      await markBatchCheckFailed(batchId, checkId);
    }
    return;
  }

  // Run checks in this batch in parallel
  const results = await Promise.all(
    checkIds.map((checkId) =>
      executeSingleCheck(ctx, checkId as ReviewCheckId)
        .then((result) => ({ checkId, result }))
        .catch((err) => ({
          checkId,
          result: {
            checkId,
            outcome: "failed" as const,
            error: err instanceof Error ? err.message : "Unknown error",
          },
        }))
    )
  );

  // Update batch status for each check
  for (const { checkId, result } of results) {
    if (result.outcome === "ran") {
      await markBatchCheckCompleted(batchId, checkId);
    } else {
      await markBatchCheckFailed(batchId, checkId);
    }
  }
}

async function runFdaChecksStep(
  batchId: string,
  reportId: string,
  userId: string,
  fdaCheckIds: string[]
): Promise<void> {
  "use step";

  const ctx = await loadContextForStep(reportId, userId);
  if (!ctx) {
    for (const checkId of fdaCheckIds) {
      await markBatchCheckFailed(batchId, checkId);
    }
    return;
  }

  // Get FDA criteria to run and group by section
  const criteria = fdaCriteriaToRun(ctx.documentType, fdaCheckIds);
  const sectionGroups = groupFdaCriteriaByTargetSection(criteria);

  // Process each section group sequentially to avoid overwhelming LLM
  for (const sectionCriteria of sectionGroups.values()) {
    try {
      const results = await executeFdaSectionChecks(ctx, sectionCriteria);
      for (const result of results) {
        if (result.outcome === "ran") {
          await markBatchCheckCompleted(batchId, result.checkId);
        } else {
          await markBatchCheckFailed(batchId, result.checkId);
        }
      }
    } catch {
      // If the entire section batch fails, mark all criteria as failed
      for (const criterion of sectionCriteria) {
        await markBatchCheckFailed(batchId, `fda.${criterion.key}`);
      }
    }
  }
}

async function finishBatchStep(
  batchId: string,
  status: "completed" | "failed",
  error?: string
): Promise<void> {
  "use step";
  await finishBatch(batchId, status, error);
}

/**
 * Load review context for a step. Returns null if the report is inaccessible.
 */
async function loadContextForStep(
  reportId: string,
  userId: string
): Promise<ReviewRunContext | null> {
  try {
    // Load report with minimal auth check (user ID is already verified)
    const { db } = await import("@/db");
    const { workspaceUsers, reports } = await import("@/db/schema");
    const { eq } = await import("drizzle-orm");
    const { rowToWorkspaceUser } = await import("@/lib/auth/workspace-user");
    
    const [user] = await db
      .select()
      .from(workspaceUsers)
      .where(eq(workspaceUsers.id, userId))
      .limit(1);

    if (!user) return null;

    const workspaceUser = rowToWorkspaceUser(user);

    // Use internal report access (workflow is already authorized)
    const [report] = await db
      .select()
      .from(reports)
      .where(eq(reports.id, reportId))
      .limit(1);

    if (!report) return null;

    // Build the full report with managers (simplified for workflow context)
    const reportWithManagers = {
      ...report,
      managers: [],
      managerNames: [],
    };

    return loadReviewRunContext({
      report: reportWithManagers as never,
      user: workspaceUser,
    });
  } catch {
    return null;
  }
}
