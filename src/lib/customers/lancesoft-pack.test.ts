import fs from "node:fs";
import { describe, expect, it } from "vitest";
import PizZip from "pizzip";
import { COMMON_EVALUATION_SYSTEM_PROMPT } from "@/lib/ai/section-prompts";
import { buildInvestigationReportDefinition } from "@/lib/document-types/investigation-report";
import { buildDesignVerificationDefinition } from "@/lib/document-types/design-verification";
import { engineerReportsSubtitle } from "@/lib/document-types";
import {
  AMI_PACK,
  CONVERGENT_PACK,
  DEMO_PACK,
  LANCESOFT_PACK,
  LANCESOFT_PROMPT_VERSION,
  MJ_PACK,
  XPER_PACK,
  isDocumentTypeEnabled,
  isInsightsEnabled,
  isStatisticalAnalysisEnabled,
} from "./packs";

describe("LanceSoft customer pack", () => {
  it("enables investigation and design verification", () => {
    expect(LANCESOFT_PACK.enabledDocumentTypes).toEqual([
      "investigation_report",
      "design_verification",
    ]);
    expect(isDocumentTypeEnabled("investigation_report", LANCESOFT_PACK)).toBe(
      true
    );
    expect(isDocumentTypeEnabled("design_verification", LANCESOFT_PACK)).toBe(
      true
    );
    expect(isDocumentTypeEnabled("generic_document", LANCESOFT_PACK)).toBe(
      false
    );
    expect(
      isDocumentTypeEnabled("biocompatibility_assessment", LANCESOFT_PACK)
    ).toBe(false);
    expect(LANCESOFT_PACK.wordImportEnabled).toBe(false);
    expect(LANCESOFT_PACK.citationsAtEndOfSection).toBe(true);
    expect(LANCESOFT_PACK.expertReviewEnabled).toBe(false);
    expect(isStatisticalAnalysisEnabled(LANCESOFT_PACK)).toBe(true);
    expect(isInsightsEnabled(LANCESOFT_PACK)).toBe(false);
    expect(LANCESOFT_PACK.documentTemplatesEnabled).toBe(false);
    expect(LANCESOFT_PACK.dossiersEnabled).toBe(false);
    expect(LANCESOFT_PACK.voiceInputLanguageCodes).toEqual(["en-US"]);
    expect(LANCESOFT_PACK.unsupportedFactPolicy).toBe("block");
    expect(LANCESOFT_PACK.promptVersion).toBe(LANCESOFT_PROMPT_VERSION);
    expect(LANCESOFT_PACK.evaluationSystemPrompt).toBe(
      COMMON_EVALUATION_SYSTEM_PROMPT
    );
    expect(LANCESOFT_PACK.branding.logoLayout).toBe("wordmark");
    expect(LANCESOFT_PACK.branding.heroLogoOnWhite).toBe(true);
    expect(LANCESOFT_PACK.branding.productName).toBe("LanceSoft Inc.");
    expect(
      engineerReportsSubtitle([
        { label: "Investigation Report" },
        { label: "Design Verification Report" },
      ])
    ).toBe("Create and manage investigation and design verification reports.");
    expect(buildInvestigationReportDefinition(LANCESOFT_PACK).label).toBe(
      "Investigation Report"
    );
  });

  it("keeps the demo investigation conclusion section", () => {
    const def = buildInvestigationReportDefinition(LANCESOFT_PACK);
    expect(def.sections.map((s) => s.key)).toContain("conclusion");
    expect(def.export.templatePath).toContain(
      "lancesoft-investigation-report-template.docx"
    );
  });

  it("exports through LanceSoft Word templates", () => {
    const investigation = buildInvestigationReportDefinition(LANCESOFT_PACK);
    expect(fs.existsSync(investigation.export.templatePath)).toBe(true);
    const investigationHeader =
      new PizZip(fs.readFileSync(investigation.export.templatePath))
        .file("word/header2.xml")
        ?.asText() ?? "";
    expect(investigationHeader).toContain("LanceSoft");
    expect(investigationHeader).not.toContain("Andrei");

    const dv = buildDesignVerificationDefinition(LANCESOFT_PACK);
    expect(dv.export.templatePath).toContain(
      "lancesoft-design-verification-report-template.docx"
    );
    expect(fs.existsSync(dv.export.templatePath)).toBe(true);
    const dvHeader =
      new PizZip(fs.readFileSync(dv.export.templatePath))
        .file("word/header2.xml")
        ?.asText() ?? "";
    expect(dvHeader).toContain("LanceSoft");
    expect(dvHeader).toContain("Design Verification Report");
    expect(dvHeader).not.toContain("Andrei");
    expect(buildDesignVerificationDefinition(DEMO_PACK).export.templatePath).toContain(
      "design-verification-report-template.docx"
    );
  });

  it("ships LanceSoft logo files", () => {
    expect(fs.existsSync("public/logo-lancesoft.png")).toBe(true);
    expect(fs.existsSync("public/logo-lancesoft-white.png")).toBe(true);
    expect(fs.existsSync("public/logo-lancesoft-mark.png")).toBe(true);
  });

  it("does not change demo, MJ, Convergent, 3xper, or Ami enabled types", () => {
    expect(DEMO_PACK.enabledDocumentTypes).toEqual([
      "investigation_report",
      "design_verification",
      "generic_document",
      "biocompatibility_assessment",
    ]);
    expect(MJ_PACK.enabledDocumentTypes).toEqual([
      "investigation_report",
      "failure_investigation_report",
      "quality_risk_assessment",
      "equipment_lifecycle_report",
    ]);
    expect(CONVERGENT_PACK.enabledDocumentTypes).toEqual([
      "design_verification",
      "mechanical_design_verification",
    ]);
    expect(XPER_PACK.enabledDocumentTypes).toEqual([
      "vendor_qualification",
      "qualification_summary_report",
      "cleaning_verification_protocol",
    ]);
    expect(AMI_PACK.enabledDocumentTypes).toEqual(["investigation_report"]);
  });
});
