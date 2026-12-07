import { describe, expect, it } from "vitest";
import { evaluateRowApplicability, mdrClassesIn } from "@/lib/dossier/catalogue/applicability";
import type { ApplicabilityScope, DeviceFlag } from "@/lib/dossier/catalogue/scope-flags";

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

describe("MDR classes in conditions (plan 2, P16)", () => {
  const md = (deviceClass: "I" | "Is" | "IIa" | "IIb" | "III", flags: DeviceFlag[] = []) => ({ product: "md" as const, deviceClass, flags });
  it("reads single classes, lists and ranges", () => {
    expect(mdrClassesIn("CLASS III")).toEqual(["III"]);
    expect(mdrClassesIn("Class IIa, IIb and III")).toEqual(["IIa", "IIb", "III"]);
    expect(mdrClassesIn("CLASS IIA-III")).toEqual(["IIa", "IIb", "III"]);
    expect(mdrClassesIn("CLASS IS")).toEqual(["Is"]);
  });
  it("applies class and flag rows to an MDR scope", () => {
    expect(evaluateRowApplicability("CLASS III", md("IIb")).status).toBe("not_applicable");
    expect(evaluateRowApplicability("CLASS IIA-III", md("IIb")).status).toBe("applies");
    expect(evaluateRowApplicability("IMPLANTABLE", md("IIb", ["implantable"])).status).toBe("applies");
    expect(evaluateRowApplicability("IMPLANTABLE", md("IIb")).status).toBe("not_applicable");
    expect(evaluateRowApplicability("ALL", md("I")).reason).toBe("Applies to every MDR device");
  });
});

describe("device-type rows of the US catalogue (plan 2, P22)", () => {
  const md = { product: "md" as const, deviceClass: "III" as const, flags: [], markets: ["us" as const], usUseType: "rx" as const };
  const ivd = { product: "ivd" as const, deviceClass: "C" as const, flags: [], markets: ["us" as const], usUseType: "rx" as const };
  it("holds 809.10 rows for IVDs and 801 rows for other devices", () => {
    expect(evaluateRowApplicability("IVD", md).status).toBe("not_applicable");
    expect(evaluateRowApplicability("IVD", ivd).status).toBe("applies");
    expect(evaluateRowApplicability("MD", ivd).status).toBe("not_applicable");
    expect(evaluateRowApplicability("MD; RX", md).status).toBe("applies");
    expect(evaluateRowApplicability("IVD; OTC", ivd).status).toBe("not_applicable");
  });
});

describe("US checks on an MD dossier (plan 2, P22)", () => {
  it("runs the shared US checks and skips the IVD-only ones", async () => {
    const { MDR_MOCK_SPEC } = await import("@/lib/dossier/__fixtures__/mock-mdr/spec");
    const { runSpecChecks } = await import("@/lib/dossier/eval/spec-checks");
    const spec = { ...MDR_MOCK_SPEC, scope: { ...MDR_MOCK_SPEC.scope, marketsEu: true, marketsUs: true, usPathway: "pma" as const, usUseType: "rx" as const } };
    const { engine } = await runSpecChecks(spec as typeof MDR_MOCK_SPEC);
    const ran = engine.runs.map((r) => r.checkId);
    expect(ran).toEqual(expect.arrayContaining(["US-01", "US-02", "US-03", "US-07", "M-02"]));
    expect(ran).not.toContain("US-04");
    expect(ran).not.toContain("C-05");
    for (const f of engine.findings) for (const ref of f.catalogueRefs) expect(ref.startsWith("us:809.10"), `${f.checkId} ${ref}`).toBe(false);
  });
});
