import { describe, expect, it, vi } from "vitest";

// Catalog wires runners that import persist → `@/db` (DATABASE_URL at import).
vi.mock("@/db", () => ({ db: {} }));

import { documentTypeEnum } from "@/db/schema";
import { checksForDocumentType } from "@/lib/review/catalog";
import { STATIC_REVIEW_CHECK_IDS } from "@/lib/review/types";
import { fdaCriteriaForDocumentType } from "@/lib/review/fda-criteria";

describe("review catalog", () => {
  it("gives every check an appliesTo match on at least one document type", () => {
    const types = documentTypeEnum.enumValues;
    const seen = new Set<string>();
    for (const type of types) {
      for (const check of checksForDocumentType(type)) {
        expect(check.appliesTo(type)).toBe(true);
        seen.add(check.id);
      }
    }
    for (const id of STATIC_REVIEW_CHECK_IDS) {
      expect(seen.has(id)).toBe(true);
    }
  });

  it("declares FDA criteria for every non-generic document type", () => {
    for (const type of documentTypeEnum.enumValues) {
      if (
        type === "generic_document" ||
        type === "cleaning_verification_protocol"
      ) {
        expect(fdaCriteriaForDocumentType(type)).toEqual([]);
        expect(
          checksForDocumentType(type).some((check) => check.category === "fda")
        ).toBe(false);
        continue;
      }
      const fda = fdaCriteriaForDocumentType(type);
      expect(fda.length).toBeGreaterThan(0);
      expect(fda.every((row) => row.key.startsWith("fda."))).toBe(true);
    }
  });

  it("adds ELR labelled-cell and next-PRQ checks only on equipment lifecycle reports", () => {
    const elr = checksForDocumentType("equipment_lifecycle_report").map(
      (check) => check.id
    );
    expect(elr).toContain("report.elr.labelled_cells");
    expect(elr).toContain("report.elr.next_prq_due");
    expect(
      checksForDocumentType("investigation_report").some((check) =>
        check.id.startsWith("report.elr.")
      )
    ).toBe(false);
  });

  it("keeps Citations and Writing on generic documents", () => {
    const ids = checksForDocumentType("generic_document").map((check) => check.id);
    expect(ids).toContain("citations.resolves");
    expect(ids).toContain("writing.grammar");
    expect(ids.some((id) => id.startsWith("report.criteria."))).toBe(false);
  });

  it("adds generalized labelled_cells check to document types with structured tables (excluding ELR)", () => {
    // These types use the generalized labelled_cells check
    const typesWithGeneralizedCheck = [
      "quality_risk_assessment",
      "qualification_summary_report",
      "cleaning_verification_protocol",
      "vendor_qualification",
      "failure_investigation_report",
      "design_verification",
    ] as const;

    for (const type of typesWithGeneralizedCheck) {
      const ids = checksForDocumentType(type).map((check) => check.id);
      expect(ids).toContain("report.labelled_cells");
    }

    // ELR uses its own battle-tested report.elr.labelled_cells, NOT the generalized check
    const elrIds = checksForDocumentType("equipment_lifecycle_report").map(
      (check) => check.id
    );
    expect(elrIds).not.toContain("report.labelled_cells");
    expect(elrIds).toContain("report.elr.labelled_cells");

    // Investigation report does not have structured tables
    const investigation = checksForDocumentType("investigation_report").map(
      (check) => check.id
    );
    expect(investigation).not.toContain("report.labelled_cells");

    // Generic document does not have structured tables
    const generic = checksForDocumentType("generic_document").map(
      (check) => check.id
    );
    expect(generic).not.toContain("report.labelled_cells");
  });

  it("ensures ELR has exactly one Labelled cells check", () => {
    const elrChecks = checksForDocumentType("equipment_lifecycle_report");
    const labelledCellsChecks = elrChecks.filter(
      (check) => check.label === "Labelled cells"
    );
    expect(labelledCellsChecks).toHaveLength(1);
    expect(labelledCellsChecks[0]!.id).toBe("report.elr.labelled_cells");
  });
});
