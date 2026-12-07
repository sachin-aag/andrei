import { describe, expect, it } from "vitest";
import {
  allDemoTiptapSectionKeys,
  allDemoTiptapSections,
  DEMO_TIPTAP_SECTIONS_BY_TEMPLATE_ID,
  shouldUseDemoTiptapWorkspace,
} from "./tiptap-sections";

describe("demo TipTap gallery sections", () => {
  it("uses unique prefixed keys and no angle-bracket placeholders", () => {
    const keys = allDemoTiptapSectionKeys();
    expect(new Set(keys).size).toBe(keys.length);
    expect(Object.keys(DEMO_TIPTAP_SECTIONS_BY_TEMPLATE_ID)).toHaveLength(16);
    for (const spec of allDemoTiptapSections()) {
      expect(spec.key).toMatch(/^[a-z]+_[a-z0-9_]+$/);
      expect(spec.placeholder).not.toMatch(/<[^<>]+>/);
      expect(spec.description).not.toMatch(/<[^<>]+>/);
    }
  });

  it("keeps legacy complete-template reports on the continuous body", () => {
    expect(
      shouldUseDemoTiptapWorkspace({ demoTemplateId: "capa" }, ["body"])
    ).toBe(false);
    expect(shouldUseDemoTiptapWorkspace({ demoTemplateId: "capa" })).toBe(true);
    expect(
      shouldUseDemoTiptapWorkspace(null, ["capa_problem", "capa_closure"])
    ).toBe(true);
  });
});
