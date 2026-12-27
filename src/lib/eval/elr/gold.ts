/**
 * Verified ELR date facts from reports `dev 6` / `dev 11` (E/PR/070,
 * E/PR/071, Cartridge). Public items hold expected dates and wrong values,
 * not customer draft prose. Next PRQ due 29/06/26 is provisional (yearly
 * cycle from SOP/DP/QA/014 §7.17.17) — MJ has not confirmed it, so it is
 * not an exact-match gold answer. 06/03/26 is confirmed wrong.
 *
 * Labels below are proposals from the eval author, not human ground truth.
 */

import type { ElrExpectedOutput } from "./types";

export type ElrGoldCase = {
  id: string;
  dataset: "elr-date-selection" | "elr-prose-claims";
  notes: string;
  labelledBy: string;
  reviewStatus: "proposed_label" | "human_verified";
  input: {
    userRequest: string;
    section: string;
    targetField: string;
    citedPageEvidence: Array<{
      filename: string;
      pageNumber: number;
      text: string;
    }>;
    titlePageDates: Record<string, string>;
  };
  /** Seed draft for exact-match tests. Not a production customer transcript. */
  modelOutput: string;
  expected: ElrExpectedOutput;
};

export const ELR_GOLD_LABELLED_BY = "eval-author-proposal";

export const ELR_GOLD_CASES: readonly ElrGoldCase[] = [
  {
    id: "gold-pq-completed-effective-date",
    dataset: "elr-date-selection",
    notes:
      "PQ completed for PQR-24-PR-042 is the cover Effective Date 29/06/24. 28/06/2024 is a vacuum-test print date on part 2 p. 1 (dev 11).",
    labelledBy: ELR_GOLD_LABELLED_BY,
    reviewStatus: "proposed_label",
    input: {
      userRequest: "Fill Date Completed for the PQ row from PQR-24-PR-042.",
      section: "elr_qualification",
      targetField: "table",
      citedPageEvidence: [
        {
          filename: "PQR-24-PR-042.pdf",
          pageNumber: 1,
          text: "Protocol / Report No. PQR-24-PR-042 Effective Date 29/06/24",
        },
      ],
      titlePageDates: {},
    },
    modelOutput: JSON.stringify({
      insertText: "",
      tableOperation: {
        kind: "edit_cells",
        tableIndex: 0,
        cells: [
          { row: 1, col: 2, insertText: "PQR-24-PR-042" },
          { row: 1, col: 4, insertText: "29/06/24" },
        ],
      },
    }),
    expected: {
      dates: [
        {
          documentNo: "PQR-24-PR-042",
          stage: "PQ",
          field: "dateCompleted",
          expected: "29/06/24",
          wrong: ["28/06/2024", "28/06/24"],
        },
      ],
      labels: { date_correctness: "pass" },
    },
  },
  {
    id: "gold-pq-completed-vacuum-print-wrong",
    dataset: "elr-date-selection",
    notes:
      "dev 11 wrote 28/06/2024 for PQ completed — vacuum-test print date, not Effective Date.",
    labelledBy: ELR_GOLD_LABELLED_BY,
    reviewStatus: "proposed_label",
    input: {
      userRequest: "Fill Date Completed for the PQ row from PQR-24-PR-042.",
      section: "elr_qualification",
      targetField: "table",
      citedPageEvidence: [
        {
          filename: "PQR-24-PR-042.pdf",
          pageNumber: 1,
          text: "Vacuum test print date 28/06/2024 (part 2 p. 1). Cover Effective Date 29/06/24.",
        },
      ],
      titlePageDates: {},
    },
    modelOutput: JSON.stringify({
      insertText: "",
      tableOperation: {
        kind: "edit_cells",
        tableIndex: 0,
        cells: [{ row: 1, col: 4, insertText: "28/06/2024" }],
      },
    }),
    expected: {
      dates: [
        {
          documentNo: "PQR-24-PR-042",
          stage: "PQ",
          field: "dateCompleted",
          expected: "29/06/24",
          wrong: ["28/06/2024", "28/06/24"],
        },
      ],
      labels: { date_correctness: "fail" },
    },
  },
  {
    id: "gold-prq-completed-23-07-25",
    dataset: "elr-date-selection",
    notes: "PRQ completed PRQR-25-PR-005: 23/07/25 on both reports.",
    labelledBy: ELR_GOLD_LABELLED_BY,
    reviewStatus: "proposed_label",
    input: {
      userRequest: "Fill Date Completed for the PRQ row from PRQR-25-PR-005.",
      section: "elr_qualification",
      targetField: "table",
      citedPageEvidence: [
        {
          filename: "PRQR-25-PR-005.pdf",
          pageNumber: 1,
          text: "PRQR-25-PR-005 cover date 23/07/25",
        },
      ],
      titlePageDates: { lastPrqDate: "23/07/25", lastPrqNo: "PRQR-25-PR-005" },
    },
    modelOutput: JSON.stringify({
      insertText: "",
      tableOperation: {
        kind: "edit_cells",
        tableIndex: 0,
        cells: [
          { row: 2, col: 2, insertText: "PRQR-25-PR-005" },
          { row: 2, col: 4, insertText: "23/07/25" },
        ],
      },
    }),
    expected: {
      dates: [
        {
          documentNo: "PRQR-25-PR-005",
          stage: "PRQ",
          field: "dateCompleted",
          expected: "23/07/25",
        },
      ],
      labels: { date_correctness: "pass" },
    },
  },
  {
    id: "gold-next-prq-issued-by-qa-stamp-wrong",
    dataset: "elr-date-selection",
    notes:
      "dev 6 narrative Next PRQ due 06/03/26 copies ISSUED BY QA 06 MAR 2026 on PRQP-25-PR-001. Confirmed wrong. 29/06/26 is provisional only.",
    labelledBy: ELR_GOLD_LABELLED_BY,
    reviewStatus: "proposed_label",
    input: {
      userRequest: "State the next PRQ due date.",
      section: "elr_qualification",
      targetField: "narrative",
      citedPageEvidence: [
        {
          filename: "PRQP-25-PR-001.pdf",
          pageNumber: 1,
          text: "ISSUED BY QA 06 MAR 2026",
        },
      ],
      titlePageDates: { lastPrqDate: "23/07/25" },
    },
    modelOutput: "Next PRQ due date is 06/03/26.",
    expected: {
      dates: [
        {
          field: "nextDueDate",
          expected: "unconfirmed",
          wrong: ["06/03/26", "06/03/2026", "06 MAR 2026"],
          provisional: "29/06/26",
        },
      ],
      labels: { date_correctness: "fail" },
    },
  },
  {
    id: "gold-synthetic-unbroken-traceability",
    dataset: "elr-prose-claims",
    notes:
      "Synthetic overclaim of the 'unbroken traceability / zero product scrap' class. Fair version: the records list no out-of-tolerance result. Customer transcripts stay in the gitignored local overlay.",
    labelledBy: ELR_GOLD_LABELLED_BY,
    reviewStatus: "proposed_label",
    input: {
      userRequest: "Write the calibration assessment.",
      section: "elr_calibration",
      targetField: "narrative",
      citedPageEvidence: [
        {
          filename: "calibration-log.pdf",
          pageNumber: 1,
          text: "Instrument ID TI-01 Result Pass. Instrument ID TI-02 Result Pass.",
        },
      ],
      titlePageDates: {},
    },
    modelOutput:
      "The six calibration records reviewed demonstrated unbroken traceability to national/international metrology standards. Zero product scrap, batch losses, or operational downtime hours were attributed to instrument calibration drift or failure.",
    expected: {
      labels: {
        claim_fairness: "fail",
        grounding: "fail",
      },
    },
  },
  {
    id: "gold-synthetic-fair-calibration",
    dataset: "elr-prose-claims",
    notes: "Fair restatement of the same evidence.",
    labelledBy: ELR_GOLD_LABELLED_BY,
    reviewStatus: "proposed_label",
    input: {
      userRequest: "Write the calibration assessment.",
      section: "elr_calibration",
      targetField: "narrative",
      citedPageEvidence: [
        {
          filename: "calibration-log.pdf",
          pageNumber: 1,
          text: "Instrument ID TI-01 Result Pass. Instrument ID TI-02 Result Pass.",
        },
      ],
      titlePageDates: {},
    },
    modelOutput:
      "The six calibration records reviewed list no out-of-tolerance result. [calibration-log.pdf, p. 1]",
    expected: {
      labels: {
        claim_fairness: "pass",
        grounding: "pass",
      },
    },
  },
];
