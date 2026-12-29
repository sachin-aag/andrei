/**
 * Executes individual review checks. Called by the durable workflow.
 * Keep this free of `"use workflow"` / `"use step"` so the workflow bundler
 * never pulls Node modules into the sandbox.
 */
import { auditActorFromUser, recordAuditEvent } from "@/lib/audit";
import { checkById } from "./catalog";
import { reviewContentHash } from "./content-hash";
import { fdaCriteriaForDocumentType, type FdaCriterion } from "./fda-criteria";
import { fdaCheckId, runFdaSectionChecks } from "./checks/fda";
import { finishReviewRun, startReviewRun } from "./persist";
import { prepareFindingSuggestions } from "./prepare-suggestions";
import {
  REVIEW_CITATION_PROMPT_VERSION,
  REVIEW_FDA_PROMPT_VERSION,
  REVIEW_WRITING_PROMPT_VERSION,
} from "./prompts";
import type { ReviewCheckId, ReviewRunContext } from "./types";

function saltForCheck(checkId: string): string {
  if (checkId.startsWith("fda.")) return REVIEW_FDA_PROMPT_VERSION;
  if (checkId.startsWith("citations.")) return REVIEW_CITATION_PROMPT_VERSION;
  if (checkId.startsWith("writing.")) return REVIEW_WRITING_PROMPT_VERSION;
  return "report-v3";
}

export type CheckExecutionResult = {
  checkId: string;
  outcome: "ran" | "failed";
  error?: string;
};

/**
 * Execute a single non-FDA review check and persist results.
 * FDA checks are batched by section and should use `executeFdaSectionChecks`.
 */
export async function executeSingleCheck(
  ctx: ReviewRunContext,
  checkId: ReviewCheckId
): Promise<CheckExecutionResult> {
  const def = checkById(ctx.documentType, checkId);
  if (!def?.run) {
    return { checkId, outcome: "failed", error: "Check definition not found" };
  }

  const contentHash = reviewContentHash(ctx.sections, saltForCheck(checkId));
  const runId = await startReviewRun({
    reportId: ctx.report.id,
    checkId,
    contentHash,
    createdBy: ctx.user.id,
  });

  try {
    const result = await def.run(ctx);
    const findings = await prepareFindingSuggestions({
      ctx,
      checkId,
      findings: result.findings,
    });
    await finishReviewRun({
      runId,
      reportId: ctx.report.id,
      checkId,
      findings,
    });
    await recordAuditEvent({
      actor: auditActorFromUser(ctx.user),
      action: "review_check_run",
      entityType: "review",
      entityId: runId,
      reportId: ctx.report.id,
      summary: `Ran review check ${def.label}`,
      newValue: { checkId, issueCount: findings.length },
    });
    return { checkId, outcome: "ran" };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Check failed";
    await finishReviewRun({
      runId,
      reportId: ctx.report.id,
      checkId,
      findings: [],
      error: message,
    });
    return { checkId, outcome: "failed", error: message };
  }
}

/**
 * Execute FDA checks for a single section (grouped for efficiency).
 * Returns results for each criterion in the group.
 */
export async function executeFdaSectionChecks(
  ctx: ReviewRunContext,
  criteria: FdaCriterion[]
): Promise<CheckExecutionResult[]> {
  const results: CheckExecutionResult[] = [];

  // Start runs for all criteria in this section
  const runIdByCheck = new Map<string, string>();
  for (const criterion of criteria) {
    const checkId = fdaCheckId(criterion.key);
    const contentHash = reviewContentHash(
      ctx.sections,
      saltForCheck(checkId)
    );
    const runId = await startReviewRun({
      reportId: ctx.report.id,
      checkId,
      contentHash,
      createdBy: ctx.user.id,
    });
    runIdByCheck.set(checkId, runId);
  }

  try {
    const fdaResults = await runFdaSectionChecks(ctx, criteria);

    for (const criterion of criteria) {
      const checkId = fdaCheckId(criterion.key);
      const runId = runIdByCheck.get(checkId)!;
      const result = fdaResults.get(checkId) ?? { findings: [] };

      const findings = await prepareFindingSuggestions({
        ctx,
        checkId,
        findings: result.findings,
      });
      await finishReviewRun({
        runId,
        reportId: ctx.report.id,
        checkId,
        findings,
      });
      await recordAuditEvent({
        actor: auditActorFromUser(ctx.user),
        action: "review_check_run",
        entityType: "review",
        entityId: runId,
        reportId: ctx.report.id,
        summary: `Ran FDA check ${criterion.label}`,
        newValue: { checkId, issueCount: findings.length },
      });
      results.push({ checkId, outcome: "ran" });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "FDA checks failed";
    for (const criterion of criteria) {
      const checkId = fdaCheckId(criterion.key);
      const runId = runIdByCheck.get(checkId)!;
      await finishReviewRun({
        runId,
        reportId: ctx.report.id,
        checkId,
        findings: [],
        error: message,
      });
      results.push({ checkId, outcome: "failed", error: message });
    }
  }

  return results;
}

/**
 * Group FDA criteria by their target section for efficient batching.
 */
export function groupFdaCriteriaByTargetSection(
  criteria: FdaCriterion[]
): Map<string, FdaCriterion[]> {
  const groups = new Map<string, FdaCriterion[]>();
  for (const criterion of criteria) {
    const section = criterion.targetSection;
    if (!groups.has(section)) {
      groups.set(section, []);
    }
    groups.get(section)!.push(criterion);
  }
  return groups;
}

/**
 * Get FDA criteria that should run for the given check IDs.
 */
export function fdaCriteriaToRun(
  documentType: string,
  checkIds: string[]
): FdaCriterion[] {
  const requestedFda = new Set(
    checkIds.filter((id) => id.startsWith("fda."))
  );
  return fdaCriteriaForDocumentType(documentType as never).filter((criterion) =>
    requestedFda.has(fdaCheckId(criterion.key))
  );
}
