import { describe, expect, it } from "vitest";
import {
  DEMO_PACK,
  MJ_PACK,
  CONVERGENT_PACK,
  XPER_PACK,
  AMI_PACK,
} from "@/lib/customers/packs";
import {
  BLANK_DOCUMENT_TEMPLATE,
  DEMO_DOCUMENT_TEMPLATES,
  DEMO_TEMPLATE_SECTIONS,
  demoTemplateById,
  demoTemplateMetadata,
  demoTemplateTitleFromMetadata,
  isDemoTemplateExportReady,
  isDocumentTemplatesEnabled,
  listedDemoTemplates,
  listedDemoTemplatesInSection,
  resolveEnabledDemoTemplate,
  templatePreviewLines,
} from "./index";
import { allDemoTiptapSectionKeys } from "./tiptap-sections";

describe("demo document templates", () => {
  it("is on for demo and off for other packs", () => {
    expect(isDocumentTemplatesEnabled(DEMO_PACK)).toBe(true);
    expect(isDocumentTemplatesEnabled(MJ_PACK)).toBe(false);
    expect(isDocumentTemplatesEnabled(CONVERGENT_PACK)).toBe(false);
    expect(isDocumentTemplatesEnabled(XPER_PACK)).toBe(false);
    expect(isDocumentTemplatesEnabled(AMI_PACK)).toBe(false);
  });

  it("lists six gallery sections", () => {
    expect(DEMO_TEMPLATE_SECTIONS.map((section) => section.id)).toEqual([
      "supply_chain",
      "design",
      "operations",
      "quality",
      "ma_integration",
      "biocompatibility",
    ]);
  });

  it("lists M&A Integration templates in order as generic documents", () => {
    const ma = listedDemoTemplatesInSection("ma_integration");
    expect(ma.map((t) => t.id)).toEqual([
      "document-template-transfer",
      "dhf-dmr-transfer",
      "risk-file-transfer",
      "eco-migration",
      "supplier-vendor-transfer",
      "quality-agreement-transfer",
      "equipment-qualification-transfer",
      "process-test-method-transfer",
      "part-bom-migration",
      "complaint-capa-migration",
    ]);
    expect(ma.every((t) => t.documentType === "generic_document")).toBe(true);
  });

  it("lists Biocompatibility templates with Total Material Assessment first", () => {
    const bio = listedDemoTemplatesInSection("biocompatibility");
    expect(bio.map((t) => t.id)).toEqual([
      "total-material-assessment",
      "biological-evaluation-plan",
      "chemical-characterization-report",
      "toxicological-risk-assessment",
      "extractables-leachables-protocol",
      "material-equivalence-justification",
      "restricted-substance-pfas-screen",
      "biological-testing-summary",
      "biocompatibility-change-impact",
      "material-composition-declaration",
    ]);
    expect(demoTemplateById("total-material-assessment")?.documentType).toBe(
      "biocompatibility_assessment"
    );
    expect(
      bio
        .slice(1)
        .every((t) => t.documentType === "generic_document")
    ).toBe(true);
  });

  it("hides the blank document from section grids", () => {
    expect(BLANK_DOCUMENT_TEMPLATE.listed).toBe(false);
    expect(listedDemoTemplates().some((t) => t.id === "blank-document")).toBe(
      false
    );
    expect(demoTemplateById("blank-document")?.documentType).toBe(
      "generic_document"
    );
  });

  it("lists Supply Chain templates in auditor-logical order", () => {
    const supply = listedDemoTemplatesInSection("supply_chain");
    expect(supply.map((t) => t.id)).toEqual([
      "supplier-control-procedure",
      "supplier-risk-classification",
      "approved-supplier-list",
      "vendor-qualification",
      "vendor-qualification-report",
      "supplier-audit-report",
      "quality-agreement",
      "purchase-order-purchasing-data",
      "incoming-inspection-coc-coa",
      "supplier-corrective-action-request",
      "demand-supply-forecast",
    ]);
    expect(supply.every((t) => t.documentType === "generic_document")).toBe(
      true
    );
  });

  it("maps design verification and deviations to structured types", () => {
    expect(demoTemplateById("design-verification")?.documentType).toBe(
      "design_verification"
    );
    expect(demoTemplateById("deviations")?.documentType).toBe(
      "investigation_report"
    );
    expect(demoTemplateById("design-verification")?.outlineMarkdown).toBeUndefined();
    expect(demoTemplateById("deviations")?.outlineMarkdown).toBeUndefined();
  });

  it("marks the first three templates of every section and structured types as export-ready", () => {
    for (const section of DEMO_TEMPLATE_SECTIONS) {
      const firstThree = listedDemoTemplatesInSection(section.id).slice(0, 3);
      expect(firstThree).toHaveLength(3);
      for (const template of firstThree) {
        expect(isDemoTemplateExportReady(template)).toBe(true);
      }
    }

    const ready = listedDemoTemplates().filter((template) =>
      isDemoTemplateExportReady(template)
    );
    expect(ready.map((template) => template.id).toSorted()).toEqual([
      "approved-supplier-list",
      "biological-evaluation-plan",
      "capa",
      "change-control",
      "chemical-characterization-report",
      "design-specs",
      "design-verification",
      "deviations",
      "dfmea",
      "dhf-dmr-transfer",
      "document-template-transfer",
      "equipment-qualification-plan",
      "equipment-qualification-report",
      "process-flow-diagram",
      "risk-file-transfer",
      "supplier-control-procedure",
      "supplier-risk-classification",
      "total-material-assessment",
      "user-requirements",
    ]);
    expect(
      isDemoTemplateExportReady(demoTemplateById("vendor-qualification")!)
    ).toBe(false);
    expect(isDemoTemplateExportReady(BLANK_DOCUMENT_TEMPLATE)).toBe(false);
    expect(
      isDemoTemplateExportReady(demoTemplateById("demand-supply-forecast")!)
    ).toBe(false);
    expect(demoTemplateById("demand-supply-forecast")?.viewerHref).toBe(
      "/templates/demand-supply-forecast"
    );
  });

  it("gives every complete generic template blank TipTap sections instead of a Word-like body", () => {
    const completeGeneric = listedDemoTemplates().filter(
      (template) =>
        template.documentType === "generic_document" &&
        isDemoTemplateExportReady(template)
    );
    expect(completeGeneric).toHaveLength(16);

    const seenKeys = new Set<string>();
    for (const template of completeGeneric) {
      const sections = template.tiptapSections ?? [];
      expect(sections.length, template.id).toBeGreaterThanOrEqual(5);
      expect(template.outlineMarkdown, template.id).toBeUndefined();
      expect(templatePreviewLines(template), template.id).toEqual(
        sections.slice(0, 5).map((section) => section.label)
      );
      for (const section of sections) {
        expect(section.key, template.id).toMatch(/^[a-z0-9_]+$/);
        expect(seenKeys.has(section.key), `duplicate key ${section.key}`).toBe(
          false
        );
        seenKeys.add(section.key);
        expect(section.label.length, section.key).toBeGreaterThan(0);
        expect(section.placeholder.length, section.key).toBeGreaterThan(0);
        expect(section.placeholder, section.key).not.toMatch(/<[^<>]+>/);
        expect(section.description, section.key).not.toMatch(/<[^<>]+>/);
      }
    }
    expect(seenKeys.size).toBe(allDemoTiptapSectionKeys().length);
  });

  it("gives every listed template a title, description, and preview lines", () => {
    for (const template of listedDemoTemplates()) {
      expect(template.title.length).toBeGreaterThan(0);
      expect(template.description.length).toBeGreaterThan(0);
      expect(templatePreviewLines(template).length).toBeGreaterThan(0);
      if (
        template.documentType === "generic_document" &&
        !isDemoTemplateExportReady(template) &&
        !template.viewerHref
      ) {
        expect(template.outlineMarkdown?.includes("#")).toBe(true);
      }
    }
  });

  it("resolves templates only when the pack enables the gallery", () => {
    expect(resolveEnabledDemoTemplate("capa", DEMO_PACK)?.title).toBe("CAPA");
    expect(resolveEnabledDemoTemplate("capa", MJ_PACK)).toBeUndefined();
    expect(resolveEnabledDemoTemplate("not-a-template", DEMO_PACK)).toBeUndefined();
  });

  it("stamps template identity for report metadata", () => {
    const capa = demoTemplateById("capa")!;
    expect(demoTemplateMetadata(capa)).toEqual({
      demoTemplateId: "capa",
      demoTemplateTitle: "CAPA",
      demoTemplateSection: "quality",
    });
    expect(
      demoTemplateTitleFromMetadata({
        demoTemplateTitle: "CAPA",
      })
    ).toBe("CAPA");
    expect(demoTemplateTitleFromMetadata({})).toBeNull();
  });

  it("keeps catalog ids unique", () => {
    const ids = DEMO_DOCUMENT_TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
