import { NextResponse } from "next/server";
import { after } from "next/server";
import { eq, inArray, and } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { reportSections, criteriaEvaluations } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth/session";
import {
  evaluateSection,
  evaluationContentHash,
  type AllSectionsContent,
} from "@/lib/ai/evaluate";
import { normalizeAnalyzeToolResults } from "@/lib/ai/evaluate-run-helpers";
import {
  getDocumentType,
  getEvaluatableSections,
  isValidSection,
  mergeSectionForType,
} from "@/lib/document-types";
import { sectionsReadyForEvaluation } from "@/lib/ai/evaluation-readiness";
import {
  flushLangfuseTraces,
  observeRouteHandler,
  setRouteObservationIO,
  withPropagatedAttributes,
} from "@/lib/observability/langfuse";
import { auditActorFromUser, recordAuditEvent } from "@/lib/audit";
import { requireReportAccess } from "@/lib/reports/require-report-access";
import {
  aiBudgetExceededResponse,
  isAiBudgetExceededError,
} from "@/lib/ai/usage";
import {
  assertFreeTierQuotaAvailable,
  recordAiRun,
  isFreeTierQuotaExceededError,
  freeTierQuotaExceededResponse,
} from "@/lib/signup";

export const maxDuration = 60;

const bodySchema = z.object({
  sections: z.array(z.string()).optional(),
  reason: z.enum(["manual", "idle", "post-action"]).optional(),
});

export const POST = observeRouteHandler(
  "report-criteria-evaluate",
  handleEvaluatePost
);

async function handleEvaluatePost(
  req: Request,
  { params }: { params: Promise<{ reportId: string }> }
) {
  const currentUser = await getCurrentUser();
  const { reportId } = await params;
  const access = await requireReportAccess(reportId, currentUser);
  if (!access.ok) {
    return NextResponse.json({ error: access.error }, { status: access.status });
  }
  const { report, user } = access;
  const documentType = report.documentType;
  const def = getDocumentType(documentType);
  const evaluatable = getEvaluatableSections(documentType).map((s) => s.key);

  const body = await req.json().catch(() => ({}));
  const parsed = bodySchema.safeParse(body);
  const requestedSections = parsed.success ? parsed.data.sections : undefined;

  const evalSet = new Set(evaluatable);
  const targetSections = (requestedSections ?? evaluatable)
    .filter((s) => isValidSection(documentType, s))
    .filter((s) => evalSet.has(s));

  const runEvaluation = async (): Promise<Response> => {
    // Check free-tier quota before running evaluation
    try {
      await assertFreeTierQuotaAvailable(user.id);
    } catch (err) {
      if (isFreeTierQuotaExceededError(err)) {
        return freeTierQuotaExceededResponse(err);
      }
      throw err;
    }

    const sectionRows = await db
      .select()
      .from(reportSections)
      .where(
        and(
          eq(reportSections.reportId, reportId),
          inArray(reportSections.section, targetSections)
        )
      );

    const allEvaluatableRows = await db
      .select()
      .from(reportSections)
      .where(
        and(
          eq(reportSections.reportId, reportId),
          inArray(reportSections.section, evaluatable)
        )
      );
    const bySection = new Map<string, (typeof allEvaluatableRows)[number]>();
    for (const row of allEvaluatableRows) bySection.set(row.section, row);

    const readiness = sectionsReadyForEvaluation({
      documentType,
      targets: targetSections,
      documentNo: String(report.documentNo ?? ""),
      contentFor: (section) => {
        if (section === "cover_page") return report.metadata;
        const row = bySection.get(section);
        return row
          ? mergeSectionForType(documentType, section, row.content)
          : undefined;
      },
    });
    if (readiness.error) {
      return NextResponse.json({ error: readiness.error }, { status: 400 });
    }
    const readySet = new Set(readiness.ready);
    const readySectionRows = sectionRows.filter((row) => readySet.has(row.section));

    const existingForSections = readySectionRows.length
      ? await db
          .select()
          .from(criteriaEvaluations)
          .where(
            inArray(
              criteriaEvaluations.sectionId,
              readySectionRows.map((r) => r.id)
            )
          )
      : [];
    const existingBySectionId = new Map<string, typeof existingForSections>();
    for (const row of existingForSections) {
      const arr = existingBySectionId.get(row.sectionId) ?? [];
      arr.push(row);
      existingBySectionId.set(row.sectionId, arr);
    }

    const allSections: AllSectionsContent = {};
    for (const row of allEvaluatableRows) {
      allSections[row.section] = mergeSectionForType(
        documentType,
        row.section,
        row.content
      );
    }

    const mergedFor = (row: (typeof readySectionRows)[number]) =>
      allSections[row.section] ??
      mergeSectionForType(documentType, row.section, row.content);

    let llmResults;
    try {
      llmResults = await Promise.all(
        readySectionRows.map(async (row) => {
          const content =
            row.section === "cover_page" ? report.metadata : mergedFor(row);
          const evaluations = await evaluateSection({
            section: row.section,
            content,
            reportContext: { deviationNo: report.documentNo, date: report.date },
            allSections,
            documentType,
            report: report as never,
          });
          return {
            sectionRow: row,
            evaluations:
              documentType === "investigation_report" && row.section === "analyze"
                ? normalizeAnalyzeToolResults(content, evaluations)
                : evaluations,
          };
        })
      );
    } catch (err) {
      if (isAiBudgetExceededError(err)) {
        return aiBudgetExceededResponse(err);
      }
      throw err;
    }

    for (const { sectionRow, evaluations } of llmResults) {
      const existing = existingBySectionId.get(sectionRow.id) ?? [];
      const existingByKey = new Map(existing.map((e) => [e.criterionKey, e]));
      const sectionCriteria = def.criteriaBySection[sectionRow.section] ?? [];
      const contentHash = evaluationContentHash({
        section: sectionRow.section,
        content:
          sectionRow.section === "cover_page"
            ? report.metadata
            : mergedFor(sectionRow),
        allSections,
        criteria: sectionCriteria,
        promptVersion: def.prompts.promptVersion,
      });

      for (const evalResult of evaluations) {
        const prior = existingByKey.get(evalResult.criterionKey);
        if (prior) {
          const keepBypass = prior.bypassed && evalResult.status !== "met";
          await db
            .update(criteriaEvaluations)
            .set({
              section: sectionRow.section,
              status: evalResult.status,
              criterionLabel: evalResult.criterionLabel,
              reasoning: evalResult.reasoning,
              bypassed: keepBypass,
              evaluatedContentHash: contentHash,
              updatedAt: new Date(),
            })
            .where(eq(criteriaEvaluations.id, prior.id));
        } else {
          await db.insert(criteriaEvaluations).values({
            reportId,
            sectionId: sectionRow.id,
            section: sectionRow.section,
            criterionKey: evalResult.criterionKey,
            criterionLabel: evalResult.criterionLabel,
            status: evalResult.status,
            reasoning: evalResult.reasoning,
            evaluatedContentHash: contentHash,
          });
        }
      }
    }

    const updatedEvals = await db
      .select()
      .from(criteriaEvaluations)
      .where(eq(criteriaEvaluations.reportId, reportId));

    // Record AI run for free-tier quota tracking
    await recordAiRun(user.id);

    await recordAuditEvent({
      actor: auditActorFromUser(user),
      action: "evaluation_run",
      entityType: "evaluation",
      entityId: reportId,
      reportId,
      summary: `AI evaluation run for ${readiness.ready.join(", ")}`,
      newValue: {
        sections: readiness.ready,
        evaluationCount: updatedEvals.length,
      },
      metadata: {
        reason: parsed.success ? parsed.data.reason ?? "manual" : "manual",
      },
    });

    setRouteObservationIO({
      output: {
        reportId,
        evaluationCount: updatedEvals.length,
        sectionsEvaluated: readiness.ready,
        statusBySection: llmResults.map(({ sectionRow, evaluations }) => ({
          section: sectionRow.section,
          met: evaluations.filter((e) => e.status === "met").length,
          partiallyMet: evaluations.filter((e) => e.status === "partially_met")
            .length,
          notMet: evaluations.filter((e) => e.status === "not_met").length,
          notEvaluated: evaluations.filter((e) => e.status === "not_evaluated")
            .length,
        })),
      },
    });

    return NextResponse.json({
      evaluations: updatedEvals,
      overflowCounts: {},
    });
  };

  after(flushLangfuseTraces);

  return withPropagatedAttributes(
    {
      sessionId: reportId,
      userId: user.id,
      traceName: "report-criteria-evaluate",
      tags: ["criteria-evaluation"],
      metadata: {
        feature: "criteria-evaluation",
        documentNo: String(report.documentNo ?? ""),
        documentType,
      },
    },
    async () => {
      setRouteObservationIO({
        input: {
          reportId,
          sections: targetSections,
          documentNo: report.documentNo,
          reason: parsed.success ? parsed.data.reason ?? null : null,
        },
      });
      return runEvaluation();
    }
  );
}
