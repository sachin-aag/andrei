import type { JSONContent } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import { ELR_QUALIFICATION_HEADERS } from "@/lib/document-types/elr/sections";
import type { ReviewRunContext } from "../types";
import {
  elrNextPrqDueFindings,
  isPeriodicRequalificationRow,
  pickPrqRow,
} from "./elr-next-prq-due";

function tableDoc(rows: readonly (readonly string[])[]): JSONContent {
  return {
    type: "doc",
    content: [
      {
        type: "table",
        content: rows.map((cells, rowIndex) => ({
          type: "tableRow",
          content: cells.map((text) => ({
            type: rowIndex === 0 ? "tableHeader" : "tableCell",
            content: [
              {
                type: "paragraph",
                content: text ? [{ type: "text", text }] : [],
              },
            ],
          })),
        })),
      },
    ],
  };
}

function narrativeDoc(text: string): JSONContent {
  return {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: text ? [{ type: "text", text }] : [],
      },
    ],
  };
}

function qualRow(values: Record<string, string>): string[] {
  return [...ELR_QUALIFICATION_HEADERS].map((header) => values[header] ?? "");
}

function ctx(args: {
  metadata: Record<string, unknown>;
  rows: string[][];
  narrative?: string;
}): Pick<ReviewRunContext, "sections" | "report"> {
  return {
    report: { metadata: args.metadata } as ReviewRunContext["report"],
    sections: {
      elr_qualification: {
        table: tableDoc([ELR_QUALIFICATION_HEADERS, ...args.rows]),
        narrative: narrativeDoc(args.narrative ?? ""),
      },
    },
  };
}

describe("isPeriodicRequalificationRow", () => {
  it("keeps PRQR rows and drops performance re-qualification", () => {
    expect(
      isPeriodicRequalificationRow({
        serial: "1",
        stage: "Periodic Re-Qualification",
        documentNo: "PRQR-25-PR-001",
        formatApplicability: "Vial",
        dateCompleted: "23-Jul-2025",
        outcome: "Pass",
        discrepancyRef: "",
        nextDueDate: "29-Jun-2026",
        remarks: "",
      })
    ).toBe(true);
    expect(
      isPeriodicRequalificationRow({
        serial: "2",
        stage: "Performance Re-Qualification",
        documentNo: "RQR-25-PR-001",
        formatApplicability: "Vial",
        dateCompleted: "01-Jan-2025",
        outcome: "Pass",
        discrepancyRef: "",
        nextDueDate: "01-Jan-2026",
        remarks: "",
      })
    ).toBe(false);
  });
});

describe("pickPrqRow", () => {
  it("prefers the title-page last PRQ number", () => {
    const older = {
      serial: "1",
      stage: "PRQ",
      documentNo: "PRQR-24-PR-001",
      formatApplicability: "",
      dateCompleted: "01-Jul-2024",
      outcome: "Pass",
      discrepancyRef: "",
      nextDueDate: "01-Jul-2025",
      remarks: "",
    };
    const latest = {
      ...older,
      serial: "2",
      documentNo: "PRQR-25-PR-001",
      dateCompleted: "23-Jul-2025",
      nextDueDate: "29-Jun-2026",
    };
    expect(pickPrqRow([latest, older], "PRQR-24-PR-001")?.documentNo).toBe(
      "PRQR-24-PR-001"
    );
    expect(pickPrqRow([older, latest], "")?.documentNo).toBe("PRQR-25-PR-001");
  });
});

describe("elrNextPrqDueFindings", () => {
  it("flags a PRQ next-due that disagrees with the title page", () => {
    const findings = elrNextPrqDueFindings(
      ctx({
        metadata: { nextPrqDate: "29-Jun-2026", lastPrqNo: "PRQR-25-PR-001" },
        rows: [
          qualRow({
            "Sr. No.": "1",
            "Qualification Stage": "Periodic Re-Qualification",
            "Protocol / Report No.": "PRQR-25-PR-001",
            "Date Completed": "23-Jul-2025",
            Outcome: "Pass",
            "Next Due Date": "06-Mar-2026",
          }),
        ],
      })
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toContain("29-Jun-2026");
    expect(findings[0]?.message).toContain("06-Mar-2026");
    expect(findings[0]?.kind).toBe("needs_human");
  });

  it("flags an assessment next-due that disagrees with the title page", () => {
    const findings = elrNextPrqDueFindings(
      ctx({
        metadata: { nextPrqDate: "29-Jun-2026" },
        rows: [
          qualRow({
            "Sr. No.": "1",
            "Qualification Stage": "IQ",
            "Protocol / Report No.": "IQ-22-PR-001",
            "Date Completed": "01-Jan-2022",
            Outcome: "Pass",
          }),
        ],
        narrative: "Next PRQ is due 06 March 2026.",
      })
    );
    expect(findings.some((f) => f.contentPath === "narrative")).toBe(true);
  });

  it("is clean when title, table, and assessment name the same day", () => {
    const findings = elrNextPrqDueFindings(
      ctx({
        metadata: { nextPrqDate: "29-Jun-2026", lastPrqNo: "PRQR-25-PR-001" },
        rows: [
          qualRow({
            "Sr. No.": "1",
            "Qualification Stage": "Periodic Re-Qualification",
            "Protocol / Report No.": "PRQR-25-PR-001",
            "Date Completed": "23-Jul-2025",
            Outcome: "Pass",
            "Next Due Date": "29-Jun-2026",
          }),
        ],
        narrative: "Next PRQ is due 29 June 2026 on the yearly VMP cycle.",
      })
    );
    expect(findings).toEqual([]);
  });

  it("flags when title-page nextPrqDate is blank but Table 3 has a date", () => {
    const findings = elrNextPrqDueFindings(
      ctx({
        metadata: { nextPrqDate: "", lastPrqNo: "PRQR-25-PR-001" },
        rows: [
          qualRow({
            "Sr. No.": "1",
            "Qualification Stage": "Periodic Re-Qualification",
            "Protocol / Report No.": "PRQR-25-PR-001",
            "Date Completed": "23-Jul-2025",
            Outcome: "Pass",
            "Next Due Date": "29-Jun-2026",
          }),
        ],
      })
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toContain("blank");
    expect(findings[0]?.message).toContain("29-Jun-2026");
    expect(findings[0]?.severity).toBe("critical");
    expect(findings[0]?.contentPath).toBe("table");
  });

  it("flags when title-page nextPrqDate is blank but narrative names a date", () => {
    const findings = elrNextPrqDueFindings(
      ctx({
        metadata: { nextPrqDate: "" },
        rows: [
          qualRow({
            "Sr. No.": "1",
            "Qualification Stage": "IQ",
            "Protocol / Report No.": "IQ-22-PR-001",
            "Date Completed": "01-Jan-2022",
            Outcome: "Pass",
          }),
        ],
        narrative: "Next PRQ is due 29 June 2026.",
      })
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toContain("blank");
    expect(findings[0]?.message).toContain("29 June 2026");
    expect(findings[0]?.severity).toBe("critical");
    expect(findings[0]?.contentPath).toBe("narrative");
  });

  it("flags both table and narrative when title-page is blank and both have dates", () => {
    const findings = elrNextPrqDueFindings(
      ctx({
        metadata: { nextPrqDate: "", lastPrqNo: "PRQR-25-PR-001" },
        rows: [
          qualRow({
            "Sr. No.": "1",
            "Qualification Stage": "Periodic Re-Qualification",
            "Protocol / Report No.": "PRQR-25-PR-001",
            "Date Completed": "23-Jul-2025",
            Outcome: "Pass",
            "Next Due Date": "29-Jun-2026",
          }),
        ],
        narrative: "Next PRQ is due 29 June 2026.",
      })
    );
    expect(findings).toHaveLength(2);
    expect(findings.some((f) => f.contentPath === "table")).toBe(true);
    expect(findings.some((f) => f.contentPath === "narrative")).toBe(true);
  });

  it("is clean when title-page is blank and no dates exist elsewhere", () => {
    const findings = elrNextPrqDueFindings(
      ctx({
        metadata: { nextPrqDate: "" },
        rows: [
          qualRow({
            "Sr. No.": "1",
            "Qualification Stage": "IQ",
            "Protocol / Report No.": "IQ-22-PR-001",
            "Date Completed": "01-Jan-2022",
            Outcome: "Pass",
          }),
        ],
        narrative: "Equipment is qualified for use.",
      })
    );
    expect(findings).toEqual([]);
  });
});
