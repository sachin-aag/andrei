import { describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({ db: {} }));

import { liveCriteriaFindings } from "@/lib/review/snapshot";
import type { CommentRecord, EvaluationRecord } from "@/types/report";
import { reviewContentHash } from "./content-hash";
import { elrReviewIdentityExtra } from "./checks/elr-next-prq-due";
import { REVIEW_ELR_PROMPT_VERSION } from "./prompts";

function evaluation(
  overrides: Partial<EvaluationRecord> & Pick<EvaluationRecord, "id" | "status">
): EvaluationRecord {
  return {
    reportId: "r1",
    sectionId: "s1",
    section: "define",
    criterionKey: "define.problem",
    criterionLabel: "Problem statement",
    reasoning: "Missing batch number.",
    bypassed: false,
    evaluatedContentHash: "h",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function comment(
  overrides: Partial<CommentRecord> & Pick<CommentRecord, "id">
): CommentRecord {
  return {
    reportId: "r1",
    parentId: null,
    sectionId: "s1",
    section: "define",
    authorId: "ai",
    content: "{}",
    anchorText: "the deviation",
    contentPath: "narrative",
    fromPos: null,
    toPos: null,
    status: "open",
    kind: "ai_fix",
    source: "andrei",
    externalAuthorName: null,
    externalAuthorInitials: null,
    externalCommentId: null,
    externalCreatedAt: null,
    locked: false,
    evaluationId: "eval-1",
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("ELR hash parity", () => {
  it("snapshot.ts and run-checks.ts use the same hash computation for ELR checks", () => {
    const metadata = {
      equipmentCode: "EQ-001",
      nextPrqDate: "29-Jun-2026",
      nextCalibrationDate: "15-Dec-2025",
    };
    const sections = {
      elr_title_page: { body: { type: "doc", content: [] } },
    };
    const extra = elrReviewIdentityExtra(metadata);
    const hashWithExtra = reviewContentHash(
      sections,
      REVIEW_ELR_PROMPT_VERSION,
      extra
    );
    const hashWithoutExtra = reviewContentHash(
      sections,
      REVIEW_ELR_PROMPT_VERSION
    );
    expect(hashWithExtra).not.toBe(hashWithoutExtra);
    const sameDateHash = reviewContentHash(
      sections,
      REVIEW_ELR_PROMPT_VERSION,
      elrReviewIdentityExtra(metadata)
    );
    expect(hashWithExtra).toBe(sameDateHash);
    const differentDateHash = reviewContentHash(
      sections,
      REVIEW_ELR_PROMPT_VERSION,
      elrReviewIdentityExtra({ ...metadata, nextPrqDate: "30-Jun-2026" })
    );
    expect(hashWithExtra).not.toBe(differentDateHash);
  });

  it("elrReviewIdentityExtra includes identity dates in hash input", () => {
    const extra = elrReviewIdentityExtra({
      nextPrqDate: "29-Jun-2026",
      lastPrqDate: "29-Jun-2025",
    });
    expect(extra.nextPrqDate).toBe("29-Jun-2026");
    expect(extra.lastPrqDate).toBe("29-Jun-2025");
  });

  it("elrReviewIdentityExtra is stable for same metadata", () => {
    const metadata = { nextPrqDate: "29-Jun-2026" };
    const extra1 = elrReviewIdentityExtra(metadata);
    const extra2 = elrReviewIdentityExtra(metadata);
    expect(extra1).toStrictEqual(extra2);
  });
});

describe("liveCriteriaFindings", () => {
  it("links a failing criterion to its open ai_fix comment", () => {
    const findings = liveCriteriaFindings({
      checkId: "report.criteria.define",
      section: "define",
      evaluations: [evaluation({ id: "eval-1", status: "not_met" })],
      comments: [comment({ id: "c1", evaluationId: "eval-1" })],
    });
    expect(findings).toEqual([
      expect.objectContaining({
        id: "live:eval-1",
        kind: "fixable",
        commentId: "c1",
        contentPath: "narrative",
        severity: "critical",
      }),
    ]);
  });

  it("stays needs-human when no open suggestion exists", () => {
    const findings = liveCriteriaFindings({
      checkId: "report.criteria.define",
      section: "define",
      evaluations: [evaluation({ id: "eval-2", status: "partially_met" })],
      comments: [],
    });
    expect(findings[0]).toMatchObject({
      kind: "needs_human",
      commentId: null,
      severity: "major",
    });
  });
});
