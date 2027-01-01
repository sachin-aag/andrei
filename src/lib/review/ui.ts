export const REVIEW_CATEGORIES = [
  "report",
  "fda",
  "citations",
  "writing",
] as const;

export type ReviewCategory = (typeof REVIEW_CATEGORIES)[number];

export const STATIC_REVIEW_CHECK_IDS = [
  "citations.resolves",
  "citations.supports_claim",
  "citations.uncited_facts",
  "citations.external_refs",
  "writing.grammar",
  "writing.cross_references",
  "writing.tense",
  "report.labelled_cells",
] as const;

export type StaticReviewCheckId = (typeof STATIC_REVIEW_CHECK_IDS)[number];

export type ReviewCheckId =
  | StaticReviewCheckId
  | `report.criteria.${string}`
  | `report.elr.${string}`
  | `fda.${string}`;

export type ReviewCheckKind = "live" | "run";

export type ReviewCheckUiStatus =
  | "never_run"
  | "running"
  | "clean"
  | "issues"
  | "out_of_date"
  | "failed";

export function isReviewCategory(value: string): value is ReviewCategory {
  return (REVIEW_CATEGORIES as readonly string[]).includes(value);
}

export function categoryLabel(category: ReviewCategory): string {
  switch (category) {
    case "report":
      return "Report";
    case "fda":
      return "FDA";
    case "citations":
      return "Citations";
    case "writing":
      return "Writing";
    default: {
      const _exhaustive: never = category;
      return _exhaustive;
    }
  }
}

export type ReviewFindingDto = {
  id: string;
  checkId: string;
  section: string | null;
  contentPath: string | null;
  anchorText: string;
  message: string;
  severity: string;
  kind: string;
  commentId: string | null;
  status: string;
  metadata: Record<string, unknown>;
};

export type ReviewRunWave = {
  category?: ReviewCategory;
  checkIds?: string[];
};

/**
 * Maximum checks per wave to avoid Vercel function timeout (120s).
 * ELR and criteria checks can be expensive; keep batches small.
 */
const MAX_CHECKS_PER_WAVE = 8;

/**
 * Split Run all into waves to avoid hitting the 120s function timeout.
 *
 * - By default, splits by category first.
 * - Within each category, if there are more than MAX_CHECKS_PER_WAVE run-kind
 *   checks, further splits into sub-batches by checkIds.
 */
export function reviewRunWaves(
  checks: Array<{ id: string; kind: string; category: ReviewCategory }>,
  requested?: { checkIds?: string[]; category?: ReviewCategory }
): ReviewRunWave[] {
  if (requested?.checkIds && requested.checkIds.length > 0) {
    const ids = requested.checkIds;
    if (ids.length <= MAX_CHECKS_PER_WAVE) {
      return [{ checkIds: ids }];
    }
    const waves: ReviewRunWave[] = [];
    for (let i = 0; i < ids.length; i += MAX_CHECKS_PER_WAVE) {
      waves.push({ checkIds: ids.slice(i, i + MAX_CHECKS_PER_WAVE) });
    }
    return waves;
  }
  if (requested?.category) {
    const categoryChecks = checks.filter(
      (c) => c.kind === "run" && c.category === requested.category
    );
    if (categoryChecks.length <= MAX_CHECKS_PER_WAVE) {
      return [{ category: requested.category }];
    }
    const waves: ReviewRunWave[] = [];
    for (let i = 0; i < categoryChecks.length; i += MAX_CHECKS_PER_WAVE) {
      waves.push({
        checkIds: categoryChecks.slice(i, i + MAX_CHECKS_PER_WAVE).map((c) => c.id),
      });
    }
    return waves;
  }
  return REVIEW_CATEGORIES.flatMap((category) => {
    const categoryChecks = checks.filter(
      (c) => c.kind === "run" && c.category === category
    );
    if (categoryChecks.length === 0) return [];
    if (categoryChecks.length <= MAX_CHECKS_PER_WAVE) {
      return [{ category }];
    }
    const waves: ReviewRunWave[] = [];
    for (let i = 0; i < categoryChecks.length; i += MAX_CHECKS_PER_WAVE) {
      waves.push({
        checkIds: categoryChecks.slice(i, i + MAX_CHECKS_PER_WAVE).map((c) => c.id),
      });
    }
    return waves;
  });
}

export type ReviewCheckDto = {
  id: ReviewCheckId;
  category: ReviewCategory;
  categoryLabel: string;
  label: string;
  description: string;
  standardTag: string;
  kind: ReviewCheckKind;
  status: ReviewCheckUiStatus;
  issueCount: number;
  lastRunAt: string | null;
  error: string | null;
};
