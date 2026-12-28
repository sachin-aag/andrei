import { describe, expect, it } from "vitest";
import { calibrateAgainstLabels, formatCalibration, mergeCodeAndJudge } from "./experiment";
import type { ElrCriterionScore } from "./types";

const codePass: ElrCriterionScore = {
  criterion: "date_correctness",
  verdict: "pass",
  reasoning: "exact match",
  source: "code",
};

const judgeFail: ElrCriterionScore = {
  criterion: "date_correctness",
  verdict: "fail",
  reasoning: "judge disagrees",
  source: "judge",
};

describe("mergeCodeAndJudge", () => {
  it("does not let the judge override a settled code verdict", () => {
    const merged = mergeCodeAndJudge({
      code: [codePass],
      judge: { scores: [judgeFail], judgeRan: true },
    });
    const date = merged.find((row) => row.criterion === "date_correctness");
    expect(date).toMatchObject({ verdict: "pass", source: "code" });
  });

  it("fills remaining criteria from the judge", () => {
    const merged = mergeCodeAndJudge({
      code: [
        {
          criterion: "format_compliance",
          verdict: "unknown",
          reasoning: "no table op",
          source: "code",
        },
      ],
      judge: {
        scores: [
          {
            criterion: "claim_fairness",
            verdict: "fail",
            reasoning: "overclaim",
            source: "judge",
          },
        ],
        judgeRan: true,
      },
    });
    expect(
      merged.find((row) => row.criterion === "claim_fairness")?.verdict
    ).toBe("fail");
  });
});

describe("calibrateAgainstLabels", () => {
  it("reports TPR/TNR per criterion, treating fail as the positive class", () => {
    const cells = calibrateAgainstLabels([
      {
        labels: { claim_fairness: "fail" },
        scores: [
          {
            criterion: "claim_fairness",
            verdict: "fail",
            reasoning: "x",
            source: "judge",
          },
        ],
      },
      {
        labels: { claim_fairness: "pass" },
        scores: [
          {
            criterion: "claim_fairness",
            verdict: "pass",
            reasoning: "x",
            source: "judge",
          },
        ],
      },
      {
        labels: { claim_fairness: "fail" },
        scores: [
          {
            criterion: "claim_fairness",
            verdict: "unknown",
            reasoning: "x",
            source: "judge",
          },
        ],
      },
    ]);
    const fairness = cells.find((cell) => cell.criterion === "claim_fairness")!;
    expect(fairness).toMatchObject({ labelled: 3, tp: 1, tn: 1, unknown: 1 });
    expect(formatCalibration(cells)).toMatch(/claim_fairness/);
    expect(formatCalibration(cells)).toMatch(/TPR/);
  });
});
