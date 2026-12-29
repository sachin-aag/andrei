import { describe, expect, it } from "vitest";
import { hashForCheck, identityExtraForCheck, saltForCheck } from "./review-hash";

describe("saltForCheck", () => {
  it("returns FDA salt for fda.* checks", () => {
    expect(saltForCheck("fda.some_criterion")).toContain("fda");
  });

  it("returns citation salt for citations.* checks", () => {
    expect(saltForCheck("citations.resolves")).toContain("citation");
  });

  it("returns writing salt for writing.* checks", () => {
    expect(saltForCheck("writing.grammar")).toContain("writing");
  });

  it("returns labelled_cells salt for report.labelled_cells", () => {
    expect(saltForCheck("report.labelled_cells")).toContain("labelled");
  });

  it("returns ELR salt for report.elr.* checks", () => {
    expect(saltForCheck("report.elr.labelled_cells")).toContain("elr");
  });
});

describe("identityExtraForCheck", () => {
  const baseMetadata = {
    equipmentId: "EQ-001",
    documentNumber: "DOC-001",
    nextPrqDate: "01-Apr-2026",
    lastPrqDate: "01-Apr-2025",
    periodFrom: "01-Apr-2025",
    periodTo: "31-Mar-2026",
    productName: "Product A",
    batchNo: "BATCH-001",
    ecoDcoNo: "ECO-001",
    revision: "R01",
    capacity: "1000L",
    plantSection: "Building A",
  };

  it("returns undefined for non-report checks", () => {
    expect(identityExtraForCheck("fda.some_criterion", baseMetadata)).toBeUndefined();
    expect(identityExtraForCheck("citations.resolves", baseMetadata)).toBeUndefined();
    expect(identityExtraForCheck("writing.grammar", baseMetadata)).toBeUndefined();
  });

  it("returns all metadata fields for report.labelled_cells", () => {
    const extra = identityExtraForCheck("report.labelled_cells", baseMetadata);
    expect(extra).toBeDefined();
    
    // Should include all the fields
    expect(extra!.equipmentId).toBe("EQ-001");
    expect(extra!.documentNumber).toBe("DOC-001");
    expect(extra!.nextPrqDate).toBe("01-Apr-2026");
    expect(extra!.lastPrqDate).toBe("01-Apr-2025");
    expect(extra!.productName).toBe("Product A");
    expect(extra!.batchNo).toBe("BATCH-001");
    expect(extra!.ecoDcoNo).toBe("ECO-001");
    expect(extra!.revision).toBe("R01");
    expect(extra!.capacity).toBe("1000L");
    expect(extra!.plantSection).toBe("Building A");
  });

  it("returns all metadata fields for report.elr.labelled_cells", () => {
    const extra = identityExtraForCheck("report.elr.labelled_cells", baseMetadata);
    expect(extra).toBeDefined();
    expect(extra!.equipmentId).toBe("EQ-001");
    expect(extra!.productName).toBe("Product A");
  });

  it("returns all metadata fields for report.elr.next_prq_due", () => {
    const extra = identityExtraForCheck("report.elr.next_prq_due", baseMetadata);
    expect(extra).toBeDefined();
    expect(extra!.nextPrqDate).toBe("01-Apr-2026");
  });

  it("excludes volatile fields like createdAt", () => {
    const metaWithVolatile = {
      ...baseMetadata,
      createdAt: "2025-01-01T00:00:00Z",
      updatedAt: "2025-01-02T00:00:00Z",
      lastModified: "2025-01-02T12:00:00Z",
      id: "report-123",
    };

    const extra = identityExtraForCheck("report.labelled_cells", metaWithVolatile);
    expect(extra).toBeDefined();
    expect(extra!.createdAt).toBeUndefined();
    expect(extra!.updatedAt).toBeUndefined();
    expect(extra!.lastModified).toBeUndefined();
    expect(extra!.id).toBeUndefined();
  });

  it("includes numeric fields as strings", () => {
    const metaWithNumber = {
      ...baseMetadata,
      capacity: 1000,
    };

    const extra = identityExtraForCheck("report.labelled_cells", metaWithNumber);
    expect(extra).toBeDefined();
    expect(extra!.capacity).toBe("1000");
  });

  it("includes boolean fields as strings", () => {
    const metaWithBoolean = {
      ...baseMetadata,
      isQualified: true,
    };

    const extra = identityExtraForCheck("report.labelled_cells", metaWithBoolean);
    expect(extra).toBeDefined();
    expect(extra!.isQualified).toBe("true");
  });

  it("excludes empty string fields", () => {
    const metaWithEmpty = {
      equipmentId: "EQ-001",
      batchNo: "",
      revision: "   ",
    };

    const extra = identityExtraForCheck("report.labelled_cells", metaWithEmpty);
    expect(extra).toBeDefined();
    expect(extra!.equipmentId).toBe("EQ-001");
    expect(extra!.batchNo).toBeUndefined();
    expect(extra!.revision).toBeUndefined();
  });
});

describe("hashForCheck", () => {
  const sections = {
    elr_objective: { narrative: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Test objective" }] }] } },
  };

  it("produces different hashes when metadata changes", () => {
    const hash1 = hashForCheck({
      sections,
      checkId: "report.labelled_cells",
      metadata: { equipmentId: "EQ-001", productName: "Product A" },
    });

    const hash2 = hashForCheck({
      sections,
      checkId: "report.labelled_cells",
      metadata: { equipmentId: "EQ-001", productName: "Product B" },
    });

    expect(hash1).not.toBe(hash2);
  });

  it("produces different hashes when ecoDcoNo changes", () => {
    const hash1 = hashForCheck({
      sections,
      checkId: "report.labelled_cells",
      metadata: { ecoDcoNo: "ECO-001" },
    });

    const hash2 = hashForCheck({
      sections,
      checkId: "report.labelled_cells",
      metadata: { ecoDcoNo: "ECO-002" },
    });

    expect(hash1).not.toBe(hash2);
  });

  it("produces different hashes when batchNo changes", () => {
    const hash1 = hashForCheck({
      sections,
      checkId: "report.labelled_cells",
      metadata: { batchNo: "BATCH-001" },
    });

    const hash2 = hashForCheck({
      sections,
      checkId: "report.labelled_cells",
      metadata: { batchNo: "BATCH-002" },
    });

    expect(hash1).not.toBe(hash2);
  });

  it("produces different hashes when nextPrqDate changes", () => {
    const hash1 = hashForCheck({
      sections,
      checkId: "report.elr.next_prq_due",
      metadata: { nextPrqDate: "01-Apr-2026" },
    });

    const hash2 = hashForCheck({
      sections,
      checkId: "report.elr.next_prq_due",
      metadata: { nextPrqDate: "01-Apr-2027" },
    });

    expect(hash1).not.toBe(hash2);
  });

  it("produces same hash when only volatile fields change", () => {
    const hash1 = hashForCheck({
      sections,
      checkId: "report.labelled_cells",
      metadata: { equipmentId: "EQ-001", createdAt: "2025-01-01T00:00:00Z" },
    });

    const hash2 = hashForCheck({
      sections,
      checkId: "report.labelled_cells",
      metadata: { equipmentId: "EQ-001", createdAt: "2025-01-02T00:00:00Z" },
    });

    expect(hash1).toBe(hash2);
  });

  it("produces same hash for non-report checks regardless of metadata", () => {
    const hash1 = hashForCheck({
      sections,
      checkId: "citations.resolves",
      metadata: { equipmentId: "EQ-001" },
    });

    const hash2 = hashForCheck({
      sections,
      checkId: "citations.resolves",
      metadata: { equipmentId: "EQ-002" },
    });

    expect(hash1).toBe(hash2);
  });

  it("produces deterministic hash with sorted keys", () => {
    // Keys in different order should produce same hash
    const hash1 = hashForCheck({
      sections,
      checkId: "report.labelled_cells",
      metadata: { a: "1", b: "2", c: "3" },
    });

    const hash2 = hashForCheck({
      sections,
      checkId: "report.labelled_cells",
      metadata: { c: "3", a: "1", b: "2" },
    });

    expect(hash1).toBe(hash2);
  });
});
