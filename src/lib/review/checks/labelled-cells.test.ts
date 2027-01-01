import { describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({ db: {} }));

import { hasStructuredTables, labelledCellFindings } from "./labelled-cells";
import { doc, table, cell, header, para } from "@/lib/suggestions/merge-fixtures";

describe("hasStructuredTables", () => {
  it("returns true for document types with structured tables", () => {
    expect(hasStructuredTables("quality_risk_assessment")).toBe(true);
    expect(hasStructuredTables("qualification_summary_report")).toBe(true);
    expect(hasStructuredTables("cleaning_verification_protocol")).toBe(true);
    expect(hasStructuredTables("vendor_qualification")).toBe(true);
    expect(hasStructuredTables("failure_investigation_report")).toBe(true);
    expect(hasStructuredTables("design_verification")).toBe(true);
    expect(hasStructuredTables("mechanical_design_verification")).toBe(true);
    expect(hasStructuredTables("biocompatibility_assessment")).toBe(true);
  });

  it("returns false for ELR (uses its own check)", () => {
    expect(hasStructuredTables("equipment_lifecycle_report")).toBe(false);
  });

  it("returns false for investigation reports", () => {
    expect(hasStructuredTables("investigation_report")).toBe(false);
  });

  it("returns false for generic documents", () => {
    expect(hasStructuredTables("generic_document")).toBe(false);
  });
});

describe("labelledCellFindings", () => {
  const makePageQuote = (filename: string, page: number, text: string) => ({
    filename,
    page,
    text,
  });

  it("skips Target Completion Date columns (future/action dates)", () => {
    const sections = {
      fir_corrective_action: {
        narrative: doc(para("Corrective actions needed.")),
        table: doc(
          table([
            [header("Sr. No."), header("Action Plan"), header("Responsibility"), header("Target Completion Date")],
            [cell("1"), cell("Implement CAPA"), cell("QA Manager"), cell("15-Mar-2025 [1]")],
          ]),
          para("Citations:"),
          para("1. [CAPA-001.pdf, p. 1]")
        ),
      },
    };

    const findings = labelledCellFindings({
      sections,
      attachmentFilenames: ["CAPA-001.pdf"],
      pages: [makePageQuote("CAPA-001.pdf", 1, "CAPA document from 10-Feb-2025")],
    });

    // Should not flag Target Completion Date since it's a future/action date
    expect(findings).toHaveLength(0);
  });

  it("verifies bare Date column cells", () => {
    const sections = {
      fir_chronology: {
        narrative: doc(para("Timeline of events.")),
        table: doc(
          table([
            [header("Activity"), header("Date"), header("Observation")],
            [cell("Initial report"), cell("12-Mar-2025 [1]"), cell("Anomaly detected")],
          ]),
          para("Citations:"),
          para("1. [Report.pdf, p. 1]")
        ),
      },
    };

    const findings = labelledCellFindings({
      sections,
      attachmentFilenames: ["Report.pdf"],
      pages: [makePageQuote("Report.pdf", 1, "Date: 12-Mar-2025 Event logged")],
    });

    expect(findings).toHaveLength(0);
  });

  it("flags Date column cells when date is not on page", () => {
    const sections = {
      fir_chronology: {
        narrative: doc(para("Timeline.")),
        table: doc(
          table([
            [header("Activity"), header("Date"), header("Observation")],
            [cell("Initial report"), cell("12-Mar-2025 [1]"), cell("Anomaly detected")],
          ]),
          para("Citations:"),
          para("1. [Report.pdf, p. 1]")
        ),
      },
    };

    const findings = labelledCellFindings({
      sections,
      attachmentFilenames: ["Report.pdf"],
      pages: [makePageQuote("Report.pdf", 1, "Date: 15-Mar-2025 Different date")],
    });

    expect(findings).toHaveLength(1);
    expect(findings[0]!.message).toContain("12-Mar-2025");
    expect(findings[0]!.message).toContain("not on");
  });

  it("verifies Closure Date and Sign/Date columns", () => {
    const sections = {
      qra_mitigation: {
        narrative: doc(para("Risk mitigation actions.")),
        table: doc(
          table([
            [header("Action"), header("Closure Date"), header("Sign/Date")],
            [cell("Risk A mitigation"), cell("20-Jan-2025 [1]"), cell("QA / 20-Jan-2025 [1]")],
          ]),
          para("Citations:"),
          para("1. [QRA-001.pdf, p. 2]")
        ),
      },
    };

    const findings = labelledCellFindings({
      sections,
      attachmentFilenames: ["QRA-001.pdf"],
      pages: [makePageQuote("QRA-001.pdf", 2, "Closure Date: 20-Jan-2025 Approved by QA")],
    });

    expect(findings).toHaveLength(0);
  });

  it("verifies Calibration Due column with Month YYYY format", () => {
    const sections = {
      test_equipment: {
        table: doc(
          table([
            [header("Equipment"), header("ID"), header("Calibration Due")],
            [cell("Caliper"), cell("CAL-001"), cell("May 2024 [1]")],
          ]),
          para("Citations:"),
          para("1. [Cal-cert.pdf, p. 1]")
        ),
      },
    };

    const findings = labelledCellFindings({
      sections,
      attachmentFilenames: ["Cal-cert.pdf"],
      pages: [makePageQuote("Cal-cert.pdf", 1, "Next calibration due: May 2024")],
    });

    expect(findings).toHaveLength(0);
  });

  it("extracts dates from compound cells like doc no / date", () => {
    const sections = {
      cvp_qualification_status: {
        table: doc(
          table([
            [header("Equipment"), header("IQ Doc / Date"), header("OQ Doc / Date")],
            [cell("Reactor-001"), cell("IQ-001 / 12-Mar-2025 [1]"), cell("OQ-001 / 15-Mar-2025 [2]")],
          ]),
          para("Citations:"),
          para("1. [IQ-001.pdf, p. 1]"),
          para("2. [OQ-001.pdf, p. 1]")
        ),
      },
    };

    const findings = labelledCellFindings({
      sections,
      attachmentFilenames: ["IQ-001.pdf", "OQ-001.pdf"],
      pages: [
        makePageQuote("IQ-001.pdf", 1, "IQ completed on 12-Mar-2025"),
        makePageQuote("OQ-001.pdf", 1, "OQ completed on 15-Mar-2025"),
      ],
    });

    expect(findings).toHaveLength(0);
  });

  it("skips blank or placeholder cells in CVP batch execution tables", () => {
    const sections = {
      cvp_equipment_sampling: {
        items: [
          doc(
            table([
              [header("Sample ID"), header("Results\nBatch 1"), header("Results\nBatch 2"), header("Results\nBatch 3")],
              [cell("S-1"), cell(""), cell(""), cell("")],
            ])
          ),
        ],
      },
    };

    const findings = labelledCellFindings({
      sections,
      attachmentFilenames: [],
      pages: [],
    });

    // Blank cells should be skipped, no findings
    expect(findings).toHaveLength(0);
  });

  it("scans QSR table fields (non-table/narrative keys)", () => {
    // QSR uses field names like qsr_references which has ["table"] in RICH_FIELD_PATHS
    const sections = {
      qsr_references: {
        table: doc(
          table([
            [header("Document"), header("Effective Date")],
            [cell("SOP-001"), cell("01-Jan-2025 [1]")],
          ]),
          para("Citations:"),
          para("1. [SOP-001.pdf, p. 1]")
        ),
      },
    };

    const findings = labelledCellFindings({
      sections,
      attachmentFilenames: ["SOP-001.pdf"],
      pages: [makePageQuote("SOP-001.pdf", 1, "Effective Date: 01-Jan-2025")],
    });

    expect(findings).toHaveLength(0);
  });

  it("scans Convergent DV test_equipment table", () => {
    const sections = {
      test_equipment: {
        table: doc(
          table([
            [header("Equipment Description"), header("Manufacturer"), header("Cal. Done Date"), header("Cal. Due Date")],
            [cell("Digital Caliper"), cell("Mitutoyo"), cell("15-Jan-2024 [1]"), cell("15-Jan-2025 [1]")],
          ]),
          para("Citations:"),
          para("1. [Cal-cert.pdf, p. 1]")
        ),
      },
    };

    const findings = labelledCellFindings({
      sections,
      attachmentFilenames: ["Cal-cert.pdf"],
      pages: [makePageQuote("Cal-cert.pdf", 1, "Cal. Done Date: 15-Jan-2024\nCal. Due Date: 15-Jan-2025")],
    });

    expect(findings).toHaveLength(0);
  });
});
