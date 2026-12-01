import { describe, expect, it } from "vitest";
import { evaluateRowApplicability } from "@/lib/dossier/catalogue/applicability";
import type { ApplicabilityScope } from "@/lib/dossier/catalogue/scope-flags";

const classC: ApplicabilityScope = { deviceClass: "C", flags: [] };
const selfTestB: ApplicabilityScope = { deviceClass: "B", flags: ["self_test"] };
const status = (condition: string, scope: ApplicabilityScope) =>
  evaluateRowApplicability(condition, scope).status;

describe("evaluateRowApplicability (Catalogue v1 conditions)", () => {
  it.each([
    ["ALL", "applies"],
    ["ALL as relevant", "applies"],
    ["ALL (each claimed specimen type)", "applies"],
    ["SELF-TEST", "not_applicable"],
    ["SELF-TEST; NPT", "not_applicable"],
    ["STERILE variants only", "not_applicable"],
    ["SOFTWARE on mobile platform", "not_applicable"],
    ["INSTRUMENT; CALIB", "not_applicable"],
    ["Class C and D", "applies"],
    ["Class A and B", "not_applicable"],
    ["Class B, C, D", "applies"],
    ["Class D devices within scope of 2022/1107 Annexes II-XIII", "not_applicable"],
    ["ALL professional-use; excluded for SELF-TEST, NPT", "applies"],
    ["Professional-use only (not NPT, not SELF-TEST)", "applies"],
    ["Where variants exist", "conditional"],
    ["Where relevant (kits, reagents)", "conditional"],
    ["Non-EU manufacturer", "conditional"],
    ["", "applies"],
  ])("%s → %s for a class C professional-use device", (condition, expected) => {
    expect(status(condition, classC)).toBe(expected);
  });

  it("applies self-test rows and excludes professional-only rows for a self-test device", () => {
    expect(status("SELF-TEST", selfTestB)).toBe("applies");
    expect(status("SELF-TEST; NPT", selfTestB)).toBe("applies");
    expect(status("ALL professional-use; excluded for SELF-TEST, NPT", selfTestB)).toBe(
      "not_applicable"
    );
    expect(status("Rapid assays not for SELF-TEST/NPT", selfTestB)).toBe("not_applicable");
  });

  it("matches CALIB/CTRL and INT_PWR tags", () => {
    const scope: ApplicabilityScope = {
      deviceClass: "C",
      flags: ["calibrators_controls", "energy"],
    };
    expect(status("CALIB/CTRL", scope)).toBe("applies");
    expect(status("INT_PWR", scope)).toBe("applies");
  });

  it("stays conditional on class rows until the class is known", () => {
    expect(status("Class C and D", { deviceClass: null, flags: [] })).toBe("conditional");
  });
});
