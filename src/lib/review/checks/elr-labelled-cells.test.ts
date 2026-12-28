import type { JSONContent } from "@tiptap/core";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({ db: {} }));
vi.mock("@/lib/attachments/retrieval", () => ({
  readDocumentPage: vi.fn(),
}));

import { ELR_QUALIFICATION_HEADERS } from "@/lib/document-types/elr/sections";
import { elrLabelledCellFindings } from "./elr-labelled-cells";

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
      {
        type: "paragraph",
        content: [{ type: "text", text: "Citations:" }],
      },
      {
        type: "paragraph",
        content: [{ type: "text", text: "1. [PRQR-25-PR-001.pdf, p. 1]" }],
      },
    ],
  };
}

function qualRow(values: Record<string, string>): string[] {
  return [...ELR_QUALIFICATION_HEADERS].map((header) => values[header] ?? "");
}

function findingsFor(args: {
  dateCompleted?: string;
  nextDueDate?: string;
  remarks?: string;
  page: string;
}) {
  return elrLabelledCellFindings({
    attachmentFilenames: ["PRQR-25-PR-001.pdf"],
    pages: [
      { filename: "PRQR-25-PR-001.pdf", page: 1, text: args.page },
    ],
    sections: {
      elr_qualification: {
        table: tableDoc([
          ELR_QUALIFICATION_HEADERS,
          qualRow({
            "Sr. No.": "1",
            "Qualification Stage": "Periodic Re-Qualification",
            "Protocol / Report No.": "PRQR-25-PR-001",
            "Date Completed": args.dateCompleted ?? "",
            Outcome: "Pass",
            "Next Due Date": args.nextDueDate ?? "",
            Remarks: args.remarks ?? "[1]",
          }),
        ]),
      },
    },
  });
}

describe("elrLabelledCellFindings", () => {
  it("flags an ISSUED BY QA stamp saved as Date Completed", () => {
    const findings = findingsFor({
      dateCompleted: "06-Mar-2026",
      page: "Effective Date: 23-Jul-2025\nISSUED BY QA 06-Mar-2026\nPRQR-25-PR-001",
    });
    expect(findings.some((f) => f.metadata?.check === "labelled_cell")).toBe(
      true
    );
    expect(findings[0]?.message).toMatch(/06-Mar-2026/);
  });

  it("flags a vacuum-print date saved as Date Completed", () => {
    const findings = findingsFor({
      dateCompleted: "12-Jan-2025",
      page: "Effective Date: 23-Jul-2025\nVacuum leak test printout 12-Jan-2025",
    });
    expect(findings.some((f) => f.metadata?.check === "labelled_cell")).toBe(
      true
    );
  });

  it("accepts the labelled Effective Date", () => {
    const findings = findingsFor({
      dateCompleted: "23-Jul-2025",
      page: "Effective Date: 23-Jul-2025\nISSUED BY QA 06-Mar-2026",
    });
    expect(findings.filter((f) => f.metadata?.check === "labelled_cell")).toEqual(
      []
    );
  });

  it("flags a next-due cited to a page that does not print it", () => {
    const findings = findingsFor({
      dateCompleted: "23-Jul-2025",
      nextDueDate: "29-Jun-2026",
      page: "Effective Date: 23-Jul-2025",
    });
    expect(findings.some((f) => f.metadata?.check === "derived_value")).toBe(
      true
    );
    expect(findings.find((f) => f.metadata?.check === "derived_value")?.message).toMatch(
      /§7\.17\.17/
    );
  });

  it("flags a Date Completed that is not on the cited page", () => {
    const findings = findingsFor({
      dateCompleted: "01-Apr-2020",
      page: "Effective Date: 23-Jul-2025",
    });
    expect(findings.some((f) => f.metadata?.check === "invented_value")).toBe(
      true
    );
  });

  it("does not flag a blank Date Completed", () => {
    const findings = findingsFor({
      dateCompleted: "",
      page: "Effective Date: 23-Jul-2025\nISSUED BY QA 06-Mar-2026",
    });
    expect(findings).toEqual([]);
  });

  it("flags a derived next-due date in the narrative cited to a page that does not print it", () => {
    const findings = elrLabelledCellFindings({
      attachmentFilenames: ["PRQR-25-PR-001.pdf"],
      pages: [
        {
          filename: "PRQR-25-PR-001.pdf",
          page: 1,
          text: "Effective Date: 23-Jul-2025\nPeriodic Re-Qualification due every 12 months",
        },
      ],
      sections: {
        elr_qualification: {
          table: tableDoc([
            ELR_QUALIFICATION_HEADERS,
            qualRow({
              "Sr. No.": "1",
              "Qualification Stage": "Periodic Re-Qualification",
              "Protocol / Report No.": "PRQR-25-PR-001",
              "Date Completed": "23-Jul-2025",
              Outcome: "Pass",
              "Next Due Date": "",
              Remarks: "[1]",
            }),
          ]),
          narrative: {
            type: "doc",
            content: [
              {
                type: "paragraph",
                content: [
                  {
                    type: "text",
                    text: "The next periodic re-qualification is due on 23/07/2026 [1] per SOP/DP/QA/014 §7.17.17.",
                  },
                ],
              },
              {
                type: "paragraph",
                content: [{ type: "text", text: "Citations:" }],
              },
              {
                type: "paragraph",
                content: [
                  { type: "text", text: "1. [PRQR-25-PR-001.pdf, p. 1]" },
                ],
              },
            ],
          },
        },
      },
    });
    expect(
      findings.some((f) => f.metadata?.check === "narrative_derived_value")
    ).toBe(true);
    expect(
      findings.find((f) => f.metadata?.check === "narrative_derived_value")?.message
    ).toMatch(/23\/07\/2026/);
    expect(
      findings.find((f) => f.metadata?.check === "narrative_derived_value")?.contentPath
    ).toBe("narrative");
  });

  it("does not flag a narrative date that appears on the cited page", () => {
    const findings = elrLabelledCellFindings({
      attachmentFilenames: ["PRQR-25-PR-001.pdf"],
      pages: [
        {
          filename: "PRQR-25-PR-001.pdf",
          page: 1,
          text: "Effective Date: 23-Jul-2025\nNext due: 23/07/2026",
        },
      ],
      sections: {
        elr_qualification: {
          table: tableDoc([
            ELR_QUALIFICATION_HEADERS,
            qualRow({
              "Sr. No.": "1",
              "Qualification Stage": "Periodic Re-Qualification",
              "Protocol / Report No.": "PRQR-25-PR-001",
              "Date Completed": "23-Jul-2025",
              Outcome: "Pass",
              "Next Due Date": "",
              Remarks: "[1]",
            }),
          ]),
          narrative: {
            type: "doc",
            content: [
              {
                type: "paragraph",
                content: [
                  {
                    type: "text",
                    text: "The next periodic re-qualification is due on 23/07/2026 [1] per SOP/DP/QA/014 §7.17.17.",
                  },
                ],
              },
              {
                type: "paragraph",
                content: [{ type: "text", text: "Citations:" }],
              },
              {
                type: "paragraph",
                content: [
                  { type: "text", text: "1. [PRQR-25-PR-001.pdf, p. 1]" },
                ],
              },
            ],
          },
        },
      },
    });
    expect(
      findings.filter((f) => f.metadata?.check === "narrative_derived_value")
    ).toEqual([]);
  });
});
