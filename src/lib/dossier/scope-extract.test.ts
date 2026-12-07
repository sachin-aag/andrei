import { describe, expect, it } from "vitest";
import { extractScopeCandidates } from "@/lib/dossier/scope-extract";

describe("US pre-fill (510(k) summary)", () => {
  it("reads product code, regulation, class, predicate and submission number with quotes", () => {
    const text = [
      "510(k) Summary",
      "510(k) number",
      "K261234",
      "Product code",
      "MKZ",
      "Regulation number",
      "21 CFR 866.3390",
      "Device class",
      "Class II",
      "Predicate device",
      "K201234, ExampleAmp CT/NG Assay (Example Corp.)",
    ].join("\n");
    const out = extractScopeCandidates(text);
    expect(out.usSubmissionNumber?.value).toBe("K261234");
    expect(out.usProductCode).toEqual({ value: "MKZ", quote: "Product code MKZ" });
    expect(out.usRegulationNumber?.value).toBe("866.3390");
    expect(out.usClass?.value).toBe("II");
    expect(out.usPredicate?.value).toBe("K201234");
  });

  it("reads inline FDA identifiers", () => {
    const out = extractScopeCandidates("Product Code: QJR\nRegulatory class: II\nPredicate device: DEN200001 (Example)");
    expect(out.usProductCode?.value).toBe("QJR");
    expect(out.usClass?.value).toBe("II");
    expect(out.usPredicate?.value).toBe("DEN200001");
  });
});
