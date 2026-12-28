import { describe, expect, it, vi } from "vitest";

// Mock @/db before any imports that touch it
vi.mock("@/db", () => ({ db: {} }));

// Mock persist to avoid database operations
vi.mock("./review-batch-persist", () => ({
  createReviewBatch: vi.fn().mockResolvedValue({ id: "batch_123" }),
}));

// Mock the catalog module to control check IDs
vi.mock("./catalog", () => ({
  checksForDocumentType: vi.fn((type: string) => {
    if (type === "investigation_report") {
      return [
        { id: "report.define", category: "report" },
        { id: "report.measure", category: "report" },
        { id: "fda.criterion_1", category: "fda" },
        { id: "fda.criterion_2", category: "fda" },
        { id: "citations.resolves", category: "citations" },
        { id: "citations.support", category: "citations" },
        { id: "citations.external_refs", category: "citations" },
        { id: "writing.cross_references", category: "writing" },
        { id: "writing.grammar", category: "writing" },
      ];
    }
    if (type === "generic_document") {
      return [
        { id: "citations.resolves", category: "citations" },
        { id: "citations.support", category: "citations" },
        { id: "citations.external_refs", category: "citations" },
        { id: "writing.cross_references", category: "writing" },
        { id: "writing.grammar", category: "writing" },
      ];
    }
    return [
      { id: "report.section_1", category: "report" },
      { id: "fda.criterion", category: "fda" },
      { id: "citations.resolves", category: "citations" },
      { id: "writing.grammar", category: "writing" },
    ];
  }),
}));

import { allCheckIdsForDocumentType } from "./start-review-workflow";

describe("allCheckIdsForDocumentType", () => {
  it("includes report checks for document types with criteria", () => {
    const checkIds = allCheckIdsForDocumentType("investigation_report");

    expect(checkIds).toContain("report.define");
    expect(checkIds).toContain("report.measure");
  });

  it("includes fda checks", () => {
    const checkIds = allCheckIdsForDocumentType("investigation_report");

    expect(checkIds).toContain("fda.criterion_1");
    expect(checkIds).toContain("fda.criterion_2");
  });

  it("includes citations checks", () => {
    const checkIds = allCheckIdsForDocumentType("investigation_report");

    expect(checkIds).toContain("citations.resolves");
    expect(checkIds).toContain("citations.support");
    expect(checkIds).toContain("citations.external_refs");
  });

  it("includes writing checks", () => {
    const checkIds = allCheckIdsForDocumentType("investigation_report");

    expect(checkIds).toContain("writing.cross_references");
    expect(checkIds).toContain("writing.grammar");
  });

  it("handles document types with no report criteria", () => {
    const checkIds = allCheckIdsForDocumentType("generic_document");

    // Should still include citations and writing checks
    expect(checkIds).toContain("citations.resolves");
    expect(checkIds).toContain("writing.cross_references");

    // Should not include report checks
    const reportChecks = checkIds.filter((id) => id.startsWith("report."));
    expect(reportChecks).toHaveLength(0);
  });

  it("returns all check IDs from the catalog", () => {
    const checkIds = allCheckIdsForDocumentType("investigation_report");

    // Should have all 9 checks we mocked
    expect(checkIds).toHaveLength(9);
  });
});
