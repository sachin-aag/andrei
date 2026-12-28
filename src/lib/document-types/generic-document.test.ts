import { describe, expect, it } from "vitest";
import { DEMO_PACK, LANCESOFT_PACK, MJ_PACK } from "@/lib/customers/packs";
import {
  citationsAtEndOfSectionFor,
  editorProfileFor,
  evaluationCapabilityFor,
  getDocumentType,
  getWorkspaceSections,
  isValidSection,
  isWordImportAvailable,
  suggestionApplyModeFor,
  workspacePresentationFor,
  workspaceSections,
} from "@/lib/document-types";
import {
  allDemoTiptapSectionKeys,
  CAPA_SECTIONS,
  emptyDemoTiptapContent,
} from "@/lib/document-templates/tiptap-sections";

describe("generic document type", () => {
  it("is a continuous body with no criteria and tracked-change apply", () => {
    const def = getDocumentType("generic_document");
    expect(workspaceSections(def).map((s) => s.key)).toEqual(["body"]);
    expect(getWorkspaceSections("generic_document").map((s) => s.key)).toEqual([
      "body",
    ]);
    expect(def.sections.map((s) => s.key)).toEqual([
      "body",
      ...allDemoTiptapSectionKeys(),
    ]);
    expect(evaluationCapabilityFor(def)).toEqual({ kind: "none" });
    expect(suggestionApplyModeFor(def)).toBe("tracked_change");
    expect(editorProfileFor(def)).toBe("generic_document");
    expect(workspacePresentationFor(def)).toEqual({
      kind: "continuous_document",
      outline: true,
    });
  });

  it("switches the workspace to gallery TipTap sections when metadata names a complete template", () => {
    const keys = getWorkspaceSections("generic_document", {
      metadata: { demoTemplateId: "capa" },
    }).map((s) => s.key);
    expect(keys[0]).toBe("capa_problem");
    expect(keys).toContain("capa_closure");
    expect(keys).not.toContain("body");
  });

  it("keeps the continuous body for legacy complete-template reports that still have a body row", () => {
    expect(
      getWorkspaceSections("generic_document", {
        metadata: { demoTemplateId: "capa" },
        liveSectionKeys: ["body"],
      }).map((s) => s.key)
    ).toEqual(["body"]);
  });

  it("allows Word import on demo even though pack wordImportEnabled is off", () => {
    expect(isWordImportAvailable("generic_document", DEMO_PACK)).toBe(true);
    expect(isWordImportAvailable("generic_document", LANCESOFT_PACK)).toBe(true);
    expect(isWordImportAvailable("investigation_report", DEMO_PACK)).toBe(false);
    expect(isWordImportAvailable("investigation_report", MJ_PACK)).toBe(true);
    expect(isWordImportAvailable("design_verification", DEMO_PACK)).toBe(false);
  });

  it("uses numbered citations parked at the end of the body", () => {
    expect(getDocumentType("generic_document").citationsAtEndOfSection).toBe(
      true
    );
    expect(citationsAtEndOfSectionFor("generic_document")).toBe(true);
    expect(citationsAtEndOfSectionFor("investigation_report")).toBe(true);
    expect(citationsAtEndOfSectionFor("design_verification")).toBe(true);
  });

  it("requires ATX headings when the assistant drafts the body", () => {
    const def = getDocumentType("generic_document");
    expect(def.prompts.promptVersion).toBe("generic-document-v5");
    expect(def.chat.draftingGuidance).toContain("Document structure (required)");
    expect(def.chat.draftingGuidance).toContain("`#` document title");
    expect(def.chat.draftingGuidance).toContain("titled sections");
    expect(def.chat.persona).toContain("Always use markdown headings");
    expect(def.chat.persona).toContain("titled sections");
  });

  it("accepts gallery TipTap keys and treats empty table scaffolds as no content", () => {
    expect(isValidSection("generic_document", "capa_problem")).toBe(true);
    expect(isValidSection("generic_document", "capa_actions")).toBe(true);
    const def = getDocumentType("generic_document");
    expect(
      def.submitValidation?.({
        report: { documentNo: "CAPA-001" } as never,
        sections: CAPA_SECTIONS.map((spec) => ({
          section: spec.key,
          content: emptyDemoTiptapContent(spec),
        })),
      })
    ).toEqual({
      ok: false,
      message: "Add document content before submitting.",
    });
  });
});
