/**
 * Merge code checks with the Neon judge and (optionally) compare against
 * proposed labels. `--calibrate` reports TPR/TNR per criterion, not a
 * single accuracy number. Labels in git are proposals awaiting a human.
 */

import type {
  ElrCriterion,
  ElrCriterionScore,
  ElrEvalItemInput,
  ElrExpectedOutput,
  ElrExtractedDraft,
  ElrJudgeResult,
  ElrVerdict,
} from "./types";
import { ELR_CRITERIA } from "./types";
import { runElrCodeChecks } from "./code-checks";
import { runElrJudge } from "./judge";

export type ElrItemEval = {
  id: string;
  scores: ElrCriterionScore[];
  judgeRan: boolean;
  judgeError?: string;
};

const CODE_SETTLED: ReadonlySet<ElrVerdict> = new Set(["pass", "fail"]);

export function mergeCodeAndJudge(input: {
  code: ElrCriterionScore[];
  judge: ElrJudgeResult;
}): ElrCriterionScore[] {
  const codeBy = new Map(input.code.map((row) => [row.criterion, row]));
  const judgeBy = new Map(input.judge.scores.map((row) => [row.criterion, row]));
  return ELR_CRITERIA.map((criterion) => {
    const code = codeBy.get(criterion);
    if (code && CODE_SETTLED.has(code.verdict)) return code;
    const judged = judgeBy.get(criterion);
    if (judged) return judged;
    if (code) return code;
    return {
      criterion,
      verdict: "unknown" as const,
      reasoning: input.judge.judgeError ?? "No code check or judge score.",
      source: "code" as const,
    };
  });
}

export async function evaluateElrItem(input: {
  id: string;
  draft: ElrExtractedDraft;
  draftText: string;
  itemInput: ElrEvalItemInput;
  expected?: ElrExpectedOutput;
  runJudge: boolean;
}): Promise<ElrItemEval> {
  const code = runElrCodeChecks({
    draft: input.draft,
    draftText: input.draftText,
    expected: input.expected,
  });
  if (!input.runJudge) {
    return {
      id: input.id,
      scores: mergeCodeAndJudge({
        code,
        judge: { scores: [], judgeRan: false },
      }),
      judgeRan: false,
    };
  }
  const skipCriteria = code
    .filter((row) => CODE_SETTLED.has(row.verdict))
    .map((row) => row.criterion);
  const judge = await runElrJudge({
    itemInput: input.itemInput,
    modelOutput: input.draftText,
    skipCriteria,
  });
  return {
    id: input.id,
    scores: mergeCodeAndJudge({ code, judge }),
    judgeRan: judge.judgeRan,
    judgeError: judge.judgeError,
  };
}

export type CalibrationCell = {
  criterion: ElrCriterion;
  labelled: number;
  tp: number;
  tn: number;
  fp: number;
  fn: number;
  unknown: number;
};

function isPositive(verdict: ElrVerdict): boolean {
  return verdict === "fail";
}

/**
 * Per-criterion TPR/TNR against labels. The positive class is `fail`
 * (the failure mode), matching Langfuse guidance of one binary verdict
 * per failure mode.
 */
export function calibrateAgainstLabels(
  rows: Array<{
    scores: ElrCriterionScore[];
    labels?: Partial<Record<ElrCriterion, ElrVerdict>>;
  }>
): CalibrationCell[] {
  return ELR_CRITERIA.map((criterion) => {
    const cell: CalibrationCell = {
      criterion,
      labelled: 0,
      tp: 0,
      tn: 0,
      fp: 0,
      fn: 0,
      unknown: 0,
    };
    for (const row of rows) {
      const label = row.labels?.[criterion];
      if (label !== "pass" && label !== "fail") continue;
      cell.labelled += 1;
      const predicted =
        row.scores.find((score) => score.criterion === criterion)?.verdict ??
        "unknown";
      if (predicted === "unknown" || predicted === "not_applicable") {
        cell.unknown += 1;
        continue;
      }
      const predPos = isPositive(predicted);
      const labelPos = isPositive(label);
      if (predPos && labelPos) cell.tp += 1;
      else if (!predPos && !labelPos) cell.tn += 1;
      else if (predPos && !labelPos) cell.fp += 1;
      else cell.fn += 1;
    }
    return cell;
  });
}

export function formatCalibration(cells: readonly CalibrationCell[]): string {
  const lines = ["criterion\tlabelled\tTPR\tTNR\tunknown"];
  for (const cell of cells) {
    const tpr =
      cell.tp + cell.fn === 0
        ? "n/a"
        : (cell.tp / (cell.tp + cell.fn)).toFixed(2);
    const tnr =
      cell.tn + cell.fp === 0
        ? "n/a"
        : (cell.tn / (cell.tn + cell.fp)).toFixed(2);
    lines.push(
      `${cell.criterion}\t${cell.labelled}\t${tpr}\t${tnr}\t${cell.unknown}`
    );
  }
  return lines.join("\n");
}
