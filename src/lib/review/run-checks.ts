import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import {
  comments,
  criteriaEvaluations,
  documentPages,
  reportAttachments,
  reportSections,
} from "@/db/schema";
import { reportAttachmentPageJoin } from "@/lib/attachments/evidence-join";
import type { DocumentType } from "@/db/schema";
import { mergeSectionForType } from "@/lib/document-types";
import { normalizeCommentRecord } from "@/lib/comments/normalize";
import type { AllSectionsContent } from "@/lib/ai/evaluation-content-hash";
import type { CommentRecord, EvaluationRecord } from "@/types/report";
import { auditActorFromUser, recordAuditEvent } from "@/lib/audit";
import type { ReportWithManagers } from "@/lib/reports/require-report-access";
import type { WorkspaceUser } from "@/lib/auth/workspace-user";
import { checkById } from "./catalog";
import { reviewContentHash } from "./content-hash";
import { fdaCriteriaForDocumentType, type FdaCriterion } from "./fda-criteria";
import { mapPool } from "./map-pool";
import { finishReviewRun, latestRunsByCheck, startReviewRun } from "./persist";
import { prepareFindingSuggestions } from "./prepare-suggestions";
import {
  REVIEW_CITATION_PROMPT_VERSION,
  REVIEW_ELR_PROMPT_VERSION,
  REVIEW_FDA_PROMPT_VERSION,
  REVIEW_WRITING_PROMPT_VERSION,
} from "./prompts";
import { elrReviewIdentityExtra } from "./checks/elr-next-prq-due";
import { fdaCheckId, groupFdaCriteriaBySection, runFdaSectionChecks } from "./checks/fda";
import type { ReviewCheckId, ReviewCheckResult, ReviewRunContext } from "./types";

const RUN_CONCURRENCY = 3;

function saltForCheck(checkId: string): string {
  if (checkId.startsWith("fda.")) return REVIEW_FDA_PROMPT_VERSION;
  if (checkId.startsWith("citations.")) return REVIEW_CITATION_PROMPT_VERSION;
  if (checkId.startsWith("writing.")) return REVIEW_WRITING_PROMPT_VERSION;
  if (checkId.startsWith("report.elr.")) return REVIEW_ELR_PROMPT_VERSION;
  return "report-v3";
}

function hashForCheck(
  ctx: ReviewRunContext,
  checkId: string
): string {
  const extra = checkId.startsWith("report.elr.")
    ? elrReviewIdentityExtra(ctx.report.metadata)
    : undefined;
  return reviewContentHash(ctx.sections, saltForCheck(checkId), extra);
}

export function shouldSkipFreshCheck(args: {
  latest: { status: string; contentHash: string | null } | undefined;
  contentHash: string;
}): boolean {
  return (
    args.latest?.status === "completed" &&
    args.latest.contentHash === args.contentHash
  );
}

type ReviewJob =
  | { kind: "single"; checkId: ReviewCheckId }
  | { kind: "fda-section"; criteria: FdaCriterion[] };

export function reviewRunJobs(args: {
  checkIds: ReviewCheckId[];
  fdaCriteria: FdaCriterion[];
}): ReviewJob[] {
  const requestedFda = new Set(
    args.checkIds.filter((id) => id.startsWith("fda."))
  );
  const singles = args.checkIds
    .filter((id) => !id.startsWith("fda."))
    .map((checkId) => ({ kind: "single" as const, checkId }));
  const selected = args.fdaCriteria.filter((criterion) =>
    requestedFda.has(fdaCheckId(criterion.key))
  );
  const fdaJobs = [...groupFdaCriteriaBySection(selected).values()].map(
    (criteria) => ({ kind: "fda-section" as const, criteria })
  );
  return [...singles, ...fdaJobs];
}

/**
 * Ready extracted pages for a report attachment. Vault links share pages
 * by asset id; eval/legacy rows still match on attachment id. Pin the
 * active ingest run so a superseded extract cannot resolve a cite.
 */
export function reviewAttachmentPageJoin() {
  return and(
    reportAttachmentPageJoin(),
    eq(documentPages.ingestRunId, reportAttachments.activeIngestRunId)
  );
}

export async function loadReviewRunContext(args: {
  report: ReportWithManagers;
  user: WorkspaceUser;
}): Promise<ReviewRunContext> {
  const { report, user } = args;
  const documentType = report.documentType as DocumentType;
  const [sectionRows, evaluationRows, commentRows, attachmentRows] =
    await Promise.all([
      db
        .select()
        .from(reportSections)
        .where(eq(reportSections.reportId, report.id)),
      db
        .select()
        .from(criteriaEvaluations)
        .where(eq(criteriaEvaluations.reportId, report.id)),
      db.select().from(comments).where(eq(comments.reportId, report.id)),
      db
        .select({
          id: reportAttachments.id,
          filename: reportAttachments.filename,
          pageNumber: documentPages.pageNumber,
        })
        .from(reportAttachments)
        .leftJoin(documentPages, reviewAttachmentPageJoin())
        .where(
          and(
            eq(reportAttachments.reportId, report.id),
            isNull(reportAttachments.deletedAt)
          )
        ),
    ]);

  const sections: AllSectionsContent = {};
  for (const row of sectionRows) {
    sections[row.section] = mergeSectionForType(
      documentType,
      row.section,
      row.content
    );
  }

  const attachmentByFilename = new Map<string, string>();
  const attachmentPages: Array<{ filename: string; pageNumber: number | null }> =
    [];
  for (const row of attachmentRows) {
    attachmentByFilename.set(row.filename, row.id);
    attachmentPages.push({
      filename: row.filename,
      pageNumber: row.pageNumber ?? null,
    });
  }

  return {
    report,
    user,
    documentType,
    sections,
    sectionRows: sectionRows.map((row) => ({ id: row.id, section: row.section })),
    evaluations: evaluationRows.map((row) => ({
      ...row,
      section: row.section as EvaluationRecord["section"],
      updatedAt: row.updatedAt.toISOString(),
    })),
    comments: commentRows.map(normalizeCommentRecord) as CommentRecord[],
    attachmentFilenames: [...attachmentByFilename.keys()],
    attachmentByFilename,
    attachmentPages,
  };
}

async function persistCheckOutcome(args: {
  ctx: ReviewRunContext;
  checkId: ReviewCheckId;
  result?: ReviewCheckResult;
  error?: string;
}): Promise<"ran" | "failed"> {
  const def = checkById(args.ctx.documentType, args.checkId);
  const contentHash = hashForCheck(args.ctx, args.checkId);
  const runId = await startReviewRun({
    reportId: args.ctx.report.id,
    checkId: args.checkId,
    contentHash,
    createdBy: args.ctx.user.id,
  });
  if (args.error || !args.result) {
    await finishReviewRun({
      runId,
      reportId: args.ctx.report.id,
      checkId: args.checkId,
      findings: [],
      error: args.error ?? "Check failed",
    });
    return "failed";
  }
  const findings = await prepareFindingSuggestions({
    ctx: args.ctx,
    checkId: args.checkId,
    findings: args.result.findings,
  });
  await finishReviewRun({
    runId,
    reportId: args.ctx.report.id,
    checkId: args.checkId,
    findings,
  });
  await recordAuditEvent({
    actor: auditActorFromUser(args.ctx.user),
    action: "review_check_run",
    entityType: "review",
    entityId: runId,
    reportId: args.ctx.report.id,
    summary: `Ran review check ${def?.label ?? args.checkId}`,
    newValue: { checkId: args.checkId, issueCount: findings.length },
  });
  return "ran";
}

export async function runReviewChecks(args: {
  report: ReportWithManagers;
  user: WorkspaceUser;
  checkIds: ReviewCheckId[];
}): Promise<{ ran: string[]; failed: string[]; skipped: string[] }> {
  const ctx = await loadReviewRunContext(args);
  const latest = await latestRunsByCheck(ctx.report.id);
  const ran: string[] = [];
  const failed: string[] = [];
  const skipped: string[] = [];

  const pending: ReviewCheckId[] = [];
  for (const checkId of args.checkIds) {
    const def = checkById(ctx.documentType, checkId);
    if (!def || def.kind !== "run" || !def.run) continue;
    const contentHash = hashForCheck(ctx, checkId);
    if (shouldSkipFreshCheck({ latest: latest.get(checkId), contentHash })) {
      skipped.push(checkId);
      continue;
    }
    pending.push(checkId);
  }

  const jobs = reviewRunJobs({
    checkIds: pending,
    fdaCriteria: fdaCriteriaForDocumentType(ctx.documentType),
  });

  await mapPool(jobs, RUN_CONCURRENCY, async (job) => {
    if (job.kind === "single") {
      const def = checkById(ctx.documentType, job.checkId);
      if (!def?.run) return;
      try {
        const result = await def.run(ctx);
        const outcome = await persistCheckOutcome({
          ctx,
          checkId: job.checkId,
          result,
        });
        if (outcome === "ran") ran.push(job.checkId);
        else failed.push(job.checkId);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Check failed";
        await persistCheckOutcome({
          ctx,
          checkId: job.checkId,
          error: message,
        });
        failed.push(job.checkId);
      }
      return;
    }

    try {
      const results = await runFdaSectionChecks(ctx, job.criteria);
      for (const criterion of job.criteria) {
        const checkId = fdaCheckId(criterion.key);
        const outcome = await persistCheckOutcome({
          ctx,
          checkId,
          result: results.get(checkId) ?? { findings: [] },
        });
        if (outcome === "ran") ran.push(checkId);
        else failed.push(checkId);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Check failed";
      for (const criterion of job.criteria) {
        const checkId = fdaCheckId(criterion.key);
        await persistCheckOutcome({ ctx, checkId, error: message });
        failed.push(checkId);
      }
    }
  });

  return { ran, failed, skipped };
}
