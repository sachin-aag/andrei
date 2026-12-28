import { describe, expect, it } from "vitest";
import {
  checkExactDates,
  checkFormatCompliance,
  checkCompletenessBlanks,
  datesEqual,
  runElrCodeChecks,
} from "./code-checks";
import { ELR_GOLD_CASES } from "./gold";

describe("datesEqual", () => {
  it("treats 29/06/24 and 29/06/2024 as the same day", () => {
    expect(datesEqual("29/06/24", "29/06/2024")).toBe(true);
    expect(datesEqual("29/06/24", "28/06/2024")).toBe(false);
  });
});

describe("gold exact dates", () => {
  it("passes the verified PQ Effective Date", () => {
    const gold = ELR_GOLD_CASES.find(
      (row) => row.id === "gold-pq-completed-effective-date"
    )!;
    const score = checkExactDates({
      draftText: gold.modelOutput,
      expected: gold.expected,
    });
    expect(score.verdict).toBe("pass");
    expect(score.source).toBe("code");
  });

  it("fails the vacuum-test print date", () => {
    const gold = ELR_GOLD_CASES.find(
      (row) => row.id === "gold-pq-completed-vacuum-print-wrong"
    )!;
    expect(
      checkExactDates({
        draftText: gold.modelOutput,
        expected: gold.expected,
      }).verdict
    ).toBe("fail");
  });

  it("fails the ISSUED BY QA stamp and does not exact-match 29/06/26", () => {
    const gold = ELR_GOLD_CASES.find(
      (row) => row.id === "gold-next-prq-issued-by-qa-stamp-wrong"
    )!;
    const score = checkExactDates({
      draftText: gold.modelOutput,
      expected: gold.expected,
    });
    expect(score.verdict).toBe("fail");
    expect(score.reasoning).not.toMatch(/29\/06\/26/);
  });
});

describe("format_compliance", () => {
  it("is not_applicable for narrative", () => {
    expect(
      checkFormatCompliance({
        section: "elr_calibration",
        kind: "narrative",
        draftText: "assessment",
      }).verdict
    ).toBe("not_applicable");
  });

  it("fails a create_table missing Date Completed", () => {
    const draftText = JSON.stringify({
      insertText: "",
      tableOperation: {
        kind: "create_table",
        headers: ["Sr. No.", "Qualification Stage", "Protocol / Report No."],
        rows: [["1", "PQ", "PQR-24-PR-042"]],
      },
    });
    const score = checkFormatCompliance({
      section: "elr_qualification",
      kind: "table",
      draftText,
    });
    expect(score.verdict).toBe("fail");
    expect(score.reasoning).toMatch(/Date Completed/i);
  });
});

describe("completeness blanks", () => {
  it("fails placeholder cells", () => {
    const draftText = JSON.stringify({
      insertText: "",
      tableOperation: {
        kind: "edit_cells",
        tableIndex: 0,
        cells: [{ row: 1, col: 4, insertText: "<date completed>" }],
      },
    });
    expect(
      checkCompletenessBlanks({
        section: "elr_qualification",
        kind: "table",
        draftText,
        targetField: "table",
      }).verdict
    ).toBe("fail");
  });
});

describe("runElrCodeChecks", () => {
  it("returns three code scores without calling a judge", () => {
    const gold = ELR_GOLD_CASES[0]!;
    const scores = runElrCodeChecks({
      draft: {
        suggestionId: gold.id,
        section: gold.input.section,
        targetField: gold.input.targetField,
        kind: "table",
        text: gold.modelOutput,
      },
      draftText: gold.modelOutput,
      expected: gold.expected,
    });
    expect(scores.map((row) => row.criterion)).toEqual([
      "date_correctness",
      "completeness",
      "format_compliance",
    ]);
    expect(scores.every((row) => row.source === "code")).toBe(true);
  });
});
