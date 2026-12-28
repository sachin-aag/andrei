import { describe, expect, it } from "vitest";
import {
  DEMO_PACK,
  LANCESOFT_PACK,
  MJ_PACK,
  isDocumentTypeEnabled,
} from "@/lib/customers/packs";
import { getCriteria, getDocumentType, getWorkspaceSections } from ".";
import {
  checkCandidateMatrixPresent,
  checkContactCategorized,
  checkMaterialsInventoryPresent,
  checkRedMaterialsFlagged,
} from "./bio/deterministic-checks";
import { MATERIALS_CATALOG } from "./bio/materials-catalog";
import {
  BIO_SECTION_KEYS,
  BIO_SECTION_LABELS,
  EMPTY_BIO_CONTENT,
} from "./bio/sections";
import type { EvaluationContext } from "./types";

const TYPE = "biocompatibility_assessment";

function ctx(content: unknown): EvaluationContext {
  return {
    section: "bio_materials",
    content,
    dependencies: {},
    report: {} as EvaluationContext["report"],
  };
}

describe("biocompatibility assessment definition", () => {
  it("exposes design-selection sections with bio_ prefixes", () => {
    const sections = getWorkspaceSections(TYPE).map((s) => s.key);
    expect(sections).toEqual([...BIO_SECTION_KEYS]);
    expect(sections.every((key) => key.startsWith("bio_"))).toBe(true);
  });

  it("keeps section labels unnumbered", () => {
    for (const key of BIO_SECTION_KEYS) {
      expect(BIO_SECTION_LABELS[key]).not.toMatch(/^\d/);
    }
  });

  it("seeds empty content for every section", () => {
    for (const key of BIO_SECTION_KEYS) {
      expect(EMPTY_BIO_CONTENT[key]).toBeDefined();
    }
  });

  it("is enabled on demo and LanceSoft and disabled on MJ", () => {
    expect(isDocumentTypeEnabled(TYPE, DEMO_PACK)).toBe(true);
    expect(isDocumentTypeEnabled(TYPE, LANCESOFT_PACK)).toBe(true);
    expect(isDocumentTypeEnabled(TYPE, MJ_PACK)).toBe(false);
  });

  it("points at the committed Word template", () => {
    const def = getDocumentType(TYPE);
    expect(def.export.templatePath).toMatch(
      /biocompatibility-assessment-template\.docx$/
    );
    expect(def.documentNoLabel).toBe("BA Number");
    expect(def.prompts.promptVersion).toBe("bio-iso10993-2025-v1");
  });

  it("requires criteria on contact, materials, BEP, and candidates", () => {
    expect(getCriteria(TYPE, "bio_contact").length).toBeGreaterThan(0);
    expect(getCriteria(TYPE, "bio_materials").length).toBeGreaterThan(0);
    expect(getCriteria(TYPE, "bio_bep").length).toBeGreaterThan(0);
    expect(getCriteria(TYPE, "bio_candidates").length).toBeGreaterThan(0);
  });

  it("flags PTFE family as RED in the reference catalog", () => {
    const ptfe = MATERIALS_CATALOG.find((m) => m.id === "ptfe-family");
    expect(ptfe?.flag).toBe("red");
    expect(ptfe?.alternatives?.length).toBeGreaterThan(0);
  });
});

describe("biocompatibility deterministic checks", () => {
  it("requires contact categorization fields", () => {
    const result = checkContactCategorized!(
      ctx({
        contactNature: "",
        contactDuration: "",
        productClass: "",
        narrative: { type: "doc", content: [] },
        checklist: { type: "doc", content: [] },
      })
    );
    expect(result.status).toBe("not_met");
  });

  it("passes a complete contact categorization", () => {
    const result = checkContactCategorized!(
      ctx({
        contactNature: "blood",
        contactDuration: "prolonged",
        productClass: "blood_contacting",
        narrative: { type: "doc", content: [] },
        checklist: { type: "doc", content: [] },
      })
    );
    expect(result.status).toBe("met");
  });

  it("reads the seeded materials inventory as present", () => {
    const result = checkMaterialsInventoryPresent!(
      ctx(EMPTY_BIO_CONTENT.bio_materials)
    );
    expect(result.status).toBe("met");
  });

  it("requires notes on RED materials", () => {
    const result = checkRedMaterialsFlagged!(
      ctx(EMPTY_BIO_CONTENT.bio_materials)
    );
    expect(result.status).toBe("met");
  });

  it("requires a scored candidate matrix", () => {
    const result = checkCandidateMatrixPresent!(
      ctx(EMPTY_BIO_CONTENT.bio_candidates)
    );
    expect(result.status).toBe("met");
  });
});
