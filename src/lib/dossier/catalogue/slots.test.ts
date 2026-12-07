import { describe, expect, it } from "vitest";
import {
  DOSSIER_SLOTS,
  SCORED_SLOTS,
  getSlot,
  requiredSlots,
  slotApplicability,
  slotLabelForScope,
} from "@/lib/dossier/catalogue/slots";

const keys = (scope: Parameters<typeof requiredSlots>[0]) =>
  requiredSlots(scope).map((slot) => slot.key);

describe("Module 2 slot taxonomy", () => {
  it("has 28 Module 2 scored slots, 6 US submission slots and the unscored QMS / not TD slot", () => {
    expect(SCORED_SLOTS.filter((s) => s.group !== "us_submission")).toHaveLength(28);
    expect(SCORED_SLOTS.filter((s) => s.group === "us_submission")).toHaveLength(6);
    expect(DOSSIER_SLOTS.filter((slot) => !slot.scored).map((s) => s.key)).toEqual([
      "qms_not_td",
    ]);
    expect(new Set(DOSSIER_SLOTS.map((s) => s.key)).size).toBe(DOSSIER_SLOTS.length);
  });

  it("keeps Module 2 group sizes", () => {
    const count = (group: string) => SCORED_SLOTS.filter((s) => s.group === group).length;
    expect([
      count("admin"),
      count("identity"),
      count("labelling"),
      count("design_manufacturing"),
      count("gspr"),
      count("risk"),
      count("verification"),
      count("performance_evaluation"),
      count("post_market"),
    ]).toEqual([5, 5, 4, 2, 1, 1, 3, 4, 3]);
  });

  it("orders core slots first (PER, GSPR checklist, risk report, DoC, IFU)", () => {
    const first = keys({ deviceClass: "C", flags: [] }).slice(0, 5);
    expect(new Set(first)).toEqual(
      new Set(["ifu", "eu_doc", "gspr_checklist", "risk_management", "per"])
    );
  });

  it("requires SSP and PSUR for class C but not class B", () => {
    const classC = keys({ deviceClass: "C", flags: [] });
    const classB = keys({ deviceClass: "B", flags: [] });
    expect(classC).toContain("ssp");
    expect(classB).not.toContain("ssp");
    expect(classB).toContain("pms_report_psur");
    const slot = getSlot("pms_report_psur")!;
    expect(slotLabelForScope(slot, { deviceClass: "C", flags: [] })).toBe("PSUR");
    expect(slotLabelForScope(slot, { deviceClass: "B", flags: [] })).toBe("PMS report");
  });

  it("drops NB slots for class A", () => {
    const classA = keys({ deviceClass: "A", flags: [] });
    expect(classA).not.toContain("nb_certificate");
    expect(classA).not.toContain("nb_application");
  });

  it("turns special verification on only with a matching device flag", () => {
    const slot = getSlot("special_verification")!;
    expect(slotApplicability(slot, { deviceClass: "C", flags: [] })).toBe("not_applicable");
    expect(slotApplicability(slot, { deviceClass: "C", flags: ["software"] })).toBe("required");
  });

  it("never reports NB findings, FDA letters or QMS files as missing", () => {
    for (const key of ["nb_findings", "qms_not_td"]) {
      expect(slotApplicability(getSlot(key)!, { deviceClass: "C", flags: [] })).toBe("if_present");
    }
    expect(slotApplicability(getSlot("fda_ai_letter")!, { deviceClass: "C", flags: [], markets: ["eu", "us"] })).toBe("if_present");
    // Each market's letters belong to that market only.
    expect(slotApplicability(getSlot("fda_ai_letter")!, { deviceClass: "C", flags: [] })).toBe("not_applicable");
    expect(slotApplicability(getSlot("nb_findings")!, { deviceClass: "C", flags: [], markets: ["us"] })).toBe("not_applicable");
  });
});
