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
    // Date cells must have citation markers [n] to be verified against cited pages
    const findings = findingsFor({
      dateCompleted: "06-Mar-2026 [1]",
      page: "Effective Date: 23-Jul-2025\nISSUED BY QA 06-Mar-2026\nPRQR-25-PR-001",
    });
    expect(findings.some((f) => f.metadata?.check === "labelled_cell")).toBe(
      true
    );
    expect(findings[0]?.message).toMatch(/06-Mar-2026/);
  });

  it("flags a vacuum-print date saved as Date Completed", () => {
    const findings = findingsFor({
      dateCompleted: "12-Jan-2025 [1]",
      page: "Effective Date: 23-Jul-2025\nVacuum leak test printout 12-Jan-2025",
    });
    expect(findings.some((f) => f.metadata?.check === "labelled_cell")).toBe(
      true
    );
  });

  it("accepts the labelled Effective Date", () => {
    const findings = findingsFor({
      dateCompleted: "23-Jul-2025 [1]",
      page: "Effective Date: 23-Jul-2025\nISSUED BY QA 06-Mar-2026",
    });
    expect(findings.filter((f) => f.metadata?.check === "labelled_cell")).toEqual(
      []
    );
  });

  it("flags a next-due cited to a page that does not print it", () => {
    const findings = findingsFor({
      dateCompleted: "23-Jul-2025 [1]",
      nextDueDate: "29-Jun-2026 [1]",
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
      dateCompleted: "01-Apr-2020 [1]",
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

  it("does not flag a Date Completed without citation marker", () => {
    // Cells without [n] markers are uncited and should not be verified
    const findings = findingsFor({
      dateCompleted: "01-Apr-2020",
      page: "Effective Date: 23-Jul-2025",
    });
    // No findings because the cell has no citation marker to verify against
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

  it("checks each cell against its own citation, not the row's first citation", () => {
    // Row has two cells with different citations: Date Completed cites [1], Next Due cites [5]
    // Each cell must be verified against its own cited page, not the row's first citation
    const findings = elrLabelledCellFindings({
      attachmentFilenames: ["E-PR-068.pdf", "PRQR-25-PR-005.pdf"],
      pages: [
        {
          filename: "E-PR-068.pdf",
          page: 1,
          // This page does NOT have 23-Jul-2025, but it shouldn't matter for [5] cell
          text: "Effective Date: 01-Jan-2024\nSome other content",
        },
        {
          filename: "PRQR-25-PR-005.pdf",
          page: 1,
          // This page has the Date Completed date
          text: "Effective Date: 23-Jul-2025\nPRQR-25-PR-005 Report",
        },
      ],
      sections: {
        elr_qualification: {
          table: {
            type: "doc",
            content: [
              {
                type: "table",
                content: [
                  {
                    type: "tableRow",
                    content: ELR_QUALIFICATION_HEADERS.map((header) => ({
                      type: "tableHeader",
                      content: [
                        { type: "paragraph", content: [{ type: "text", text: header }] },
                      ],
                    })),
                  },
                  {
                    type: "tableRow",
                    content: [
                      "1",
                      "Periodic Re-Qualification",
                      "PRQR-25-PR-005 [1]", // cites [1] = E-PR-068.pdf
                      "23-Jul-2025 [5]", // cites [5] = PRQR-25-PR-005.pdf
                      "Pass",
                      "23-Jul-2026 [5]", // cites [5] = PRQR-25-PR-005.pdf
                      "See report",
                    ].map((text) => ({
                      type: "tableCell",
                      content: [
                        { type: "paragraph", content: text ? [{ type: "text", text }] : [] },
                      ],
                    })),
                  },
                ],
              },
              { type: "paragraph", content: [{ type: "text", text: "Citations:" }] },
              { type: "paragraph", content: [{ type: "text", text: "1. [E-PR-068.pdf, p. 1]" }] },
              { type: "paragraph", content: [{ type: "text", text: "5. [PRQR-25-PR-005.pdf, p. 1]" }] },
            ],
          },
        },
      },
    });

    // Date Completed "23-Jul-2025 [5]" should be checked against PRQR-25-PR-005.pdf p. 1
    // which DOES contain 23-Jul-2025, so no finding should be raised for it
    const dateCompletedFindings = findings.filter(
      (f) => f.message?.includes("23-Jul-2025")
    );
    expect(dateCompletedFindings).toEqual([]);
  });

  it("does not flag uncited cells even when other cells in the row have citations", () => {
    // Row has Date Completed with citation [5], but Next Due Date has no citation marker
    // The uncited Next Due Date should NOT be verified against any citation
    const findings = elrLabelledCellFindings({
      attachmentFilenames: ["PRQR-25-PR-005.pdf"],
      pages: [
        {
          filename: "PRQR-25-PR-005.pdf",
          page: 1,
          // This page does NOT have 23-Jul-2026 (the next due date)
          text: "Effective Date: 23-Jul-2025\nPRQR-25-PR-005 Report",
        },
      ],
      sections: {
        elr_qualification: {
          table: {
            type: "doc",
            content: [
              {
                type: "table",
                content: [
                  {
                    type: "tableRow",
                    content: ELR_QUALIFICATION_HEADERS.map((header) => ({
                      type: "tableHeader",
                      content: [
                        { type: "paragraph", content: [{ type: "text", text: header }] },
                      ],
                    })),
                  },
                  {
                    type: "tableRow",
                    content: [
                      "1",
                      "Periodic Re-Qualification",
                      "PRQR-25-PR-005",
                      "23-Jul-2025 [1]", // Date Completed with citation
                      "Pass",
                      "23-Jul-2026", // Next Due Date WITHOUT citation - should not be checked
                      "See report",
                    ].map((text) => ({
                      type: "tableCell",
                      content: [
                        { type: "paragraph", content: text ? [{ type: "text", text }] : [] },
                      ],
                    })),
                  },
                ],
              },
              { type: "paragraph", content: [{ type: "text", text: "Citations:" }] },
              { type: "paragraph", content: [{ type: "text", text: "1. [PRQR-25-PR-005.pdf, p. 1]" }] },
            ],
          },
        },
      },
    });

    // The uncited Next Due Date "23-Jul-2026" should NOT generate any finding
    // because it has no citation marker to verify against
    const nextDueFindings = findings.filter(
      (f) => f.message?.includes("23-Jul-2026") || f.message?.includes("Next Due")
    );
    expect(nextDueFindings).toEqual([]);
  });

  it("generates finding messages without literal <citation> placeholders", () => {
    // All findings should have concrete filenames and page numbers, not placeholders
    const findings = elrLabelledCellFindings({
      attachmentFilenames: ["PRQR-25-PR-001.pdf"],
      pages: [
        {
          filename: "PRQR-25-PR-001.pdf",
          page: 1,
          // Page has a stamp date but not the effective date we're looking for
          text: "ISSUED BY QA 06-Mar-2026\nSome other content",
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
              "Date Completed": "23-Jul-2025 [1]", // Date not on page
              Outcome: "Pass",
              "Next Due Date": "",
              Remarks: "",
            }),
          ]),
        },
      },
    });

    // Verify no finding message contains a literal placeholder
    for (const finding of findings) {
      expect(finding.message).not.toContain("<citation>");
      expect(finding.message).not.toContain("<table");
      expect(finding.message).not.toContain("<verify>");
      // Message should contain concrete filename and page
      if (finding.message?.includes("PRQR-25-PR-001.pdf")) {
        expect(finding.message).toMatch(/p\.\s*1/);
      }
    }
    // Should have at least one finding for the invented date
    expect(findings.length).toBeGreaterThan(0);
    expect(findings.some((f) => f.metadata?.check === "invented_value")).toBe(true);
  });
});
