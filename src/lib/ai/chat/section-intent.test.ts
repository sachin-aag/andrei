import { describe, expect, it } from "vitest";
import { chatEditableSections } from "./fields";
import {
  detectSectionIntentFromText,
  detectSectionIntentsFromText,
} from "./section-intent";

describe("detectSectionIntentFromText", () => {
  it("detects analyze intent from root cause phrasing", () => {
    expect(detectSectionIntentFromText("Draft the root cause in Analyze")).toBe(
      "analyze"
    );
  });

  it("returns null when no section is clear", () => {
    expect(detectSectionIntentFromText("hello there")).toBeNull();
  });

  it("detects design-verification sections from DV phrasing", () => {
    expect(
      detectSectionIntentFromText(
        "Draft the purpose and scope",
        "design_verification"
      )
    ).toBe("purpose_scope");
    expect(
      detectSectionIntentFromText(
        "Update the traceability matrix",
        "design_verification"
      )
    ).toBe("traceability");
    expect(
      detectSectionIntentFromText(
        "Fill in the test methods and acceptance criteria",
        "design_verification"
      )
    ).toBe("test_methods");
  });

  it("never returns a section outside the DV editable set", () => {
    const editable = new Set(chatEditableSections("design_verification"));
    for (const text of [
      "Draft the purpose and scope",
      "Update the traceability matrix",
      "Fill test results pass-fail",
      "Add the conclusion",
      "Draft define section",
    ]) {
      const intent = detectSectionIntentFromText(text, "design_verification");
      if (intent) expect(editable.has(intent)).toBe(true);
    }
    expect(
      detectSectionIntentFromText("Draft define section", "design_verification")
    ).toBeNull();
  });

  it("detects ELR Objective so a named draft does not look like an inventory", () => {
    expect(
      detectSectionIntentFromText(
        "draft the objective section",
        "equipment_lifecycle_report"
      )
    ).toBe("elr_objective");
    expect(
      detectSectionIntentFromText(
        "Draft the Objective and Scope for this ELR period.",
        "equipment_lifecycle_report"
      )
    ).toBe("elr_objective");
    expect(
      detectSectionIntentFromText(
        "Build the qualification history table from the attached protocols",
        "equipment_lifecycle_report"
      )
    ).toBe("elr_qualification");
    expect(
      detectSectionIntentFromText(
        "draft the access control table",
        "equipment_lifecycle_report"
      )
    ).toBe("elr_access_control");
    expect(
      detectSectionIntentFromText(
        "edit section 3.12",
        "equipment_lifecycle_report"
      )
    ).toBe("elr_preventive_maintenance");
    expect(
      detectSectionIntentFromText(
        "section 3.12 is preventive maintenance",
        "equipment_lifecycle_report"
      )
    ).toBe("elr_preventive_maintenance");
    expect(
      detectSectionIntentFromText(
        "update section 3.10",
        "equipment_lifecycle_report"
      )
    ).toBe("elr_monitoring");
    expect(
      detectSectionIntentFromText(
        "Identify system trends across the evidence tables",
        "equipment_lifecycle_report"
      )
    ).toBe("elr_system_trends");
    expect(
      detectSectionIntentFromText(
        "Propose prioritized actions for this ELR",
        "equipment_lifecycle_report"
      )
    ).toBe("elr_risk_actions");
    expect(
      detectSectionIntentFromText(
        "Fill the process validation review from PPQ and CPV reports",
        "equipment_lifecycle_report"
      )
    ).toBe("elr_process_validation");
    expect(
      detectSectionIntentFromText(
        "Compile the cleaning validation review",
        "equipment_lifecycle_report"
      )
    ).toBe("elr_cleaning_validation");
    expect(
      detectSectionIntentFromText(
        "Review the quality risk assessment documents for this equipment",
        "equipment_lifecycle_report"
      )
    ).toBe("elr_qra_review");
    expect(
      detectSectionIntentFromText(
        "Fill the 5.2 risk assessment and prioritized actions",
        "equipment_lifecycle_report"
      )
    ).toBe("elr_risk_actions");
  });

  it("maps QSR Contents numbers 5.2–5.4 to Control / GMP / Safety", () => {
    expect(
      detectSectionIntentFromText(
        "perfect now draft 5.2,5.3, 5.4",
        "qualification_summary_report"
      )
    ).toBe("qsr_rtm_control");
    expect(
      detectSectionIntentsFromText(
        "perfect now draft 5.2,5.3, 5.4",
        "qualification_summary_report"
      )
    ).toEqual(["qsr_rtm_control", "qsr_rtm_gmp", "qsr_rtm_safety"]);
    expect(
      detectSectionIntentsFromText(
        "Draft section 2,3,4",
        "qualification_summary_report"
      )
    ).toEqual([
      "qsr_overview",
      "qsr_background",
      "qsr_qualification_documents",
      "qsr_sops",
    ]);
    expect(
      detectSectionIntentFromText(
        "draft table 4",
        "qualification_summary_report"
      )
    ).toBe("qsr_sops");
    expect(
      detectSectionIntentsFromText(
        "populate tables 3 and 4",
        "qualification_summary_report"
      )
    ).toEqual(["qsr_qualification_documents", "qsr_sops"]);
    expect(
      detectSectionIntentFromText("5.2", "equipment_lifecycle_report")
    ).toBeNull();
  });
});

describe("Document section intent", () => {
  const bep = Object.fromEntries(
    ["bep_purpose", "bep_contact", "bep_schedule", "bep_approvals"].map((k) => [
      k,
      {},
    ])
  );

  it("matches only the sections this report has, not every template's", () => {
    expect(
      detectSectionIntentsFromText(
        "Redraft purpose and scope and the evidence schedule",
        "generic_document",
        { sections: bep }
      )
    ).toEqual(["bep_purpose", "bep_schedule"]);
  });
});
