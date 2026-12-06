import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { PROMPT_VERSION } from "@/lib/ai/section-prompts";
import { getInvestigationCriteriaBySection } from "@/lib/ai/criteria";
import { getDocumentType, listDocumentTypes, engineerReportsSubtitle } from "@/lib/document-types";
import { applyCriterionDescriptionOverrides } from "./overrides";
import { DEMO_PACK, getCustomerPack, isDocumentTypeEnabled, isInsightsEnabled, isStatisticalAnalysisEnabled } from "./packs";

describe("customer packs (demo)", () => {
  it("defaults to the demo pack", () => {
    expect(getCustomerPack().id).toBe("demo");
  });

  it("uses the shared investigation template and prompt version on demo", () => {
    expect(DEMO_PACK.investigationTemplateFile).toBe(
      "investigation-report-template.docx"
    );
    expect(DEMO_PACK.promptVersion).toBe(PROMPT_VERSION);
    expect(getDocumentType("investigation_report").export.templatePath).toContain(
      "investigation-report-template.docx"
    );
    expect(getDocumentType("investigation_report").prompts.promptVersion).toBe(
      PROMPT_VERSION
    );
  });

  it("keeps Word import off on demo", () => {
    expect(DEMO_PACK.wordImportEnabled).toBe(false);
  });

  it("parks citations at the end of each section on every pack", () => {
    expect(DEMO_PACK.citationsAtEndOfSection).toBe(true);
  });

  it("keeps expert review off on demo", () => {
    expect(DEMO_PACK.expertReviewEnabled).toBe(false);
  });

  it("enables statistical analysis on demo", () => {
    expect(DEMO_PACK.statisticalAnalysisEnabled).toBe(true);
    expect(isStatisticalAnalysisEnabled(DEMO_PACK)).toBe(true);
  });

  it("keeps Insights on demo", () => {
    expect(DEMO_PACK.insightsEnabled).toBe(true);
    expect(isInsightsEnabled(DEMO_PACK)).toBe(true);
  });

  it("keeps the document template gallery on demo", () => {
    expect(DEMO_PACK.documentTemplatesEnabled).toBe(true);
  });

  it("dictates English only on demo", () => {
    expect(DEMO_PACK.voiceInputLanguageCodes).toEqual(["en-US"]);
  });

  it("blocks unsupported hard facts on demo", () => {
    expect(DEMO_PACK.unsupportedFactPolicy).toBe("block");
  });

  it("lists investigation, design verification, and document types on demo", () => {
    expect(listDocumentTypes().map((d) => d.key)).toEqual([
      "investigation_report",
      "design_verification",
      "generic_document",
      "biocompatibility_assessment",
    ]);
    expect(isDocumentTypeEnabled("design_verification")).toBe(true);
    expect(isDocumentTypeEnabled("generic_document")).toBe(true);
  });

  it("ships a Word template for every demo document type", () => {
    for (const def of listDocumentTypes()) {
      expect(
        fs.existsSync(def.export.templatePath),
        `${def.key} template missing: ${def.export.templatePath}`
      ).toBe(true);
    }
  });

  it("describes investigation, design verification, and documents on the demo dashboard", () => {
    expect(engineerReportsSubtitle(listDocumentTypes())).toBe(
      "Create and manage investigation, design verification, document and biocompatibility assessment reports."
    );
  });

  it("keeps SOP-specific strings out of the demo eval prompt", () => {
    expect(DEMO_PACK.evaluationSystemPrompt).not.toContain("SOP/DP/QA/008");
    expect(DEMO_PACK.evaluationSystemPrompt).not.toContain("M.J. Biopharm");
  });

  it("rejects an override key that is not in the shared investigation criteria", () => {
    expect(() =>
      applyCriterionDescriptionOverrides(getInvestigationCriteriaBySection(), {
        "define.not_a_real_key": "should fail",
      })
    ).toThrow(/define.not_a_real_key/);
  });
});
