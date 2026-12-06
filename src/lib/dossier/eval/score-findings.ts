import type {
  AnswerKey,
  AnswerKeyIssue,
  AnswerKeyNearMiss,
  AnswerKeyV2Expected,
} from "@/lib/dossier/eval/answer-key-types";

/**
 * Scores engine findings against the mock dossier answer key.
 *
 * A finding hits a planted issue when (answer key "Scoring suggestion"):
 * - the check ID matches,
 * - it names the right documents: at least min(2, |issue docs|) of them,
 * - and, when the issue quotes values, the finding text mentions one.
 * Findings that hit no issue are false positives; those that also match a
 * near-miss control are reported separately (the most important FP class).
 */

export type EvalFinding = {
  checkId: string;
  /** Logical doc numbers the finding cites (e.g. ND-LB-201). */
  docNumbers: string[];
  /** Message plus quoted values; matched against the issue's wrong values. */
  text: string;
};

type Target = Pick<
  AnswerKeyIssue,
  "id" | "checkId" | "docNumbers" | "wrongValues" | "requiredDocNumbers"
>;

/**
 * Canonicalises formatting only (case, whitespace, dashes, minus sign,
 * "Rev." punctuation). Never folds characters: O ≠ 0, so MD-002 stays
 * distinguishable from the correct Basic UDI-DI.
 */
export function normalizeEvalText(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[‒-―−]/g, "-")
    .replace(/\brev\.\s*/g, "rev ")
    .replace(/\s+/g, " ")
    .trim();
}

export function findingHitsTarget(finding: EvalFinding, target: Target): boolean {
  if (finding.checkId !== target.checkId) return false;
  const cited = new Set(finding.docNumbers);
  const overlap = target.docNumbers.filter((doc) => cited.has(doc)).length;
  if (overlap < Math.min(2, target.docNumbers.length)) return false;
  if (!target.requiredDocNumbers.every((doc) => cited.has(doc))) return false;
  if (target.wrongValues.length === 0) return true;
  const text = normalizeEvalText(finding.text);
  return target.wrongValues.some((value) => text.includes(normalizeEvalText(value)));
}

function findingHitsNearMiss(finding: EvalFinding, control: AnswerKeyNearMiss): boolean {
  if (!control.checkIds.includes(finding.checkId)) return false;
  const cited = new Set(finding.docNumbers);
  const overlap = control.docNumbers.filter((doc) => cited.has(doc)).length;
  if (control.docNumbers.length > 0 && overlap < Math.min(2, control.docNumbers.length)) {
    return false;
  }
  if (control.tokens.length === 0) return true;
  const text = normalizeEvalText(finding.text);
  return control.tokens.some((token) => text.includes(normalizeEvalText(token)));
}

export type CheckScore = {
  checkId: string;
  planted: number;
  found: number;
  findings: number;
  truePositives: number;
  falsePositives: number;
  /** null when the check produced no findings. */
  precision: number | null;
  /** null when nothing was planted for the check. */
  recall: number | null;
};

export type FindingsScore = {
  perCheck: CheckScore[];
  overall: { planted: number; found: number; findings: number; precision: number | null; recall: number };
  byDifficulty: Record<AnswerKeyIssue["difficulty"], { planted: number; found: number }>;
  foundIssueIds: string[];
  missedIssueIds: string[];
  nearMissHits: { controlId: string; findingIndex: number }[];
  falsePositiveIndexes: number[];
};

const ratio = (num: number, den: number) => (den === 0 ? null : num / den);

export function scoreFindings(
  key: AnswerKey,
  findings: readonly EvalFinding[],
  issues: readonly AnswerKeyIssue[] = key.issues
): FindingsScore {
  const found = new Set<string>();
  const truePositive = new Set<number>();
  findings.forEach((finding, index) => {
    for (const issue of issues) {
      if (findingHitsTarget(finding, issue)) {
        found.add(issue.id);
        truePositive.add(index);
      }
    }
  });

  const falsePositiveIndexes = findings
    .map((_, index) => index)
    .filter((index) => !truePositive.has(index));
  const nearMissHits = falsePositiveIndexes.flatMap((findingIndex) =>
    key.nearMisses
      .filter((control) => findingHitsNearMiss(findings[findingIndex], control))
      .map((control) => ({ controlId: control.id, findingIndex }))
  );

  const checkIds = [...new Set([...issues.map((i) => i.checkId), ...findings.map((f) => f.checkId)])].sort();
  const perCheck: CheckScore[] = checkIds.map((checkId) => {
    const planted = issues.filter((i) => i.checkId === checkId);
    const indexes = findings
      .map((f, index) => ({ f, index }))
      .filter(({ f }) => f.checkId === checkId)
      .map(({ index }) => index);
    const tp = indexes.filter((index) => truePositive.has(index)).length;
    const hit = planted.filter((i) => found.has(i.id)).length;
    return {
      checkId,
      planted: planted.length,
      found: hit,
      findings: indexes.length,
      truePositives: tp,
      falsePositives: indexes.length - tp,
      precision: ratio(tp, indexes.length),
      recall: ratio(hit, planted.length),
    };
  });

  const byDifficulty = { easy: { planted: 0, found: 0 }, medium: { planted: 0, found: 0 }, hard: { planted: 0, found: 0 } };
  for (const issue of issues) {
    byDifficulty[issue.difficulty].planted += 1;
    if (found.has(issue.id)) byDifficulty[issue.difficulty].found += 1;
  }

  return {
    perCheck,
    overall: {
      planted: issues.length,
      found: found.size,
      findings: findings.length,
      precision: ratio(truePositive.size, findings.length),
      recall: issues.length === 0 ? 0 : found.size / issues.length,
    },
    byDifficulty,
    foundIssueIds: issues.filter((i) => found.has(i.id)).map((i) => i.id),
    missedIssueIds: issues.filter((i) => !found.has(i.id)).map((i) => i.id),
    nearMissHits,
    falsePositiveIndexes,
  };
}

/** A finding that exactly reproduces a target (harness self-check, tests). */
export function goldFinding(target: Target & { expectedFinding?: string; description?: string }): EvalFinding {
  return {
    checkId: target.checkId,
    docNumbers: [...target.docNumbers],
    text: [...target.wrongValues, target.expectedFinding ?? target.description ?? ""].join(" | "),
  };
}

export type V2ScenarioRow = {
  id: string;
  expectation: "verified" | "still_open" | "new";
  ok: boolean;
};

export type V2ScenarioScore = {
  rows: V2ScenarioRow[];
  pass: boolean;
};

/**
 * v1 → v2 scenario: S2 findings must no longer report the 19 closed
 * issues, must still report the open ones that v2 touched, and must report
 * the regression (R-01) and consequential C-14.
 */
export function scoreV2Scenario(
  key: AnswerKey,
  s2Findings: readonly EvalFinding[]
): V2ScenarioScore {
  const reported = (target: Target) => s2Findings.some((f) => findingHitsTarget(f, target));
  const rows: V2ScenarioRow[] = [
    ...key.issues.map((issue) => ({
      id: issue.id,
      expectation: issue.closedInV2 ? ("verified" as const) : ("still_open" as const),
      ok: issue.closedInV2 ? !reported(issue) : reported(issue),
    })),
    ...key.v2Expected.map((expected: AnswerKeyV2Expected) => ({
      id: expected.id,
      expectation: "new" as const,
      ok: reported(expected),
    })),
  ];
  return { rows, pass: rows.every((row) => row.ok) };
}
