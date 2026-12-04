import { describe, expect, it } from "vitest";
import {
  flattenTableOfContents,
  getConvergentTableOfContents,
  getReportTableOfContents,
  numberTableOfContents,
  outlineLabelsForSection,
  stripOutlinePrefix,
} from "./table-of-contents";

describe("getConvergentTableOfContents", () => {
  it("nests software DV Methods and Results like the Word recipe", () => {
    const toc = getConvergentTableOfContents("design_verification");
    expect(toc).not.toBeNull();
    expect(toc!.map((e) => e.label)).toEqual([
      "Purpose",
      "Scope",
      "Testers/Dates",
      "Methods of Measurement",
      "Deviations",
      "Results and Discussion",
      "Problem or Failure Resolution",
      "Conclusion",
      "Revision History",
    ]);

    const methods = toc!.find((e) => e.label === "Methods of Measurement");
    expect(methods?.sectionKey).toBeUndefined();
    expect(methods?.children?.map((c) => c.label)).toEqual([
      "Executed Protocol",
      "Protocol Modifications",
      "Units Under Test",
      "Test Equipment",
    ]);
    expect(methods?.children?.map((c) => c.sectionKey)).toEqual([
      "methods_of_measurement",
      "methods_of_measurement",
      "methods_of_measurement",
      "test_equipment",
    ]);

    const results = toc!.find((e) => e.label === "Results and Discussion");
    expect(results?.children?.map((c) => c.sectionKey)).toEqual([
      "results_and_discussions",
      "results_and_discussions",
      "results_and_discussions",
    ]);

    expect(toc!.find((e) => e.label === "Revision History")?.sectionKey).toBeUndefined();
    expect(toc!.find((e) => e.label === "Purpose")?.sectionKey).toBe("purpose");
  });

  it("returns numbered mechanical DV hierarchy matching the export template", () => {
    const toc = getConvergentTableOfContents("mechanical_design_verification");
    expect(toc).not.toBeNull();

    const methods = toc!.find((e) => e.label === "2. Methods of Measurement");
    expect(methods?.children?.map((c) => c.label)).toEqual([
      "2.1 Executed Protocol",
      "2.2 Protocol Deviations",
      "2.3 Units Under Test",
      "2.4 Test Equipment",
    ]);

    const results = toc!.find((e) => e.label === "4. Results and Discussion");
    expect(results?.children?.map((c) => c.sectionKey)).toEqual([
      "data_collection_forms",
      "requirements_verified",
      "observations",
    ]);
  });

  it("returns null for non-Convergent document types", () => {
    expect(getConvergentTableOfContents("investigation_report")).toBeNull();
    expect(getConvergentTableOfContents("generic_document")).toBeNull();
  });
});

describe("getReportTableOfContents", () => {
  it("numbers Convergent software DV and demo DV with 1. / 1.1", () => {
    expect(
      getReportTableOfContents("design_verification", "convergent").map(
        (e) => e.label
      )
    ).toEqual([
      "1. Purpose",
      "2. Scope",
      "3. Testers/Dates",
      "4. Methods of Measurement",
      "5. Deviations",
      "6. Results and Discussion",
      "7. Problem or Failure Resolution",
      "8. Conclusion",
      "9. Revision History",
    ]);
    expect(
      getReportTableOfContents("design_verification", "convergent").find(
        (e) => e.label === "4. Methods of Measurement"
      )?.children?.map((c) => c.label)
    ).toEqual([
      "4.1 Executed Protocol",
      "4.2 Protocol Modifications",
      "4.3 Units Under Test",
      "4.4 Test Equipment",
    ]);
    expect(
      getReportTableOfContents("design_verification", "demo").map(
        (e) => e.label
      )
    ).toEqual([
      "1. Cover Page",
      "2. Purpose & Scope",
      "3. References",
      "4. Traceability",
      "5. Test Methods / Protocol Summary",
      "6. Test Results",
      "7. Deviations & Nonconformances",
      "8. Conclusion",
      "9. Approval / Sign-off",
      "10. Appendices",
    ]);
    expect(
      getReportTableOfContents("design_verification", "mj").map((e) => e.label)
    ).toEqual(
      getReportTableOfContents("design_verification", "demo").map((e) => e.label)
    );
  });

  it("numbers investigation sections 1. 2. 3. and subsections 1.1, and omits MJ Conclusion", () => {
    const demo = getReportTableOfContents("investigation_report", "demo");
    expect(demo.map((e) => e.label)).toEqual([
      "1. Define",
      "2. Measure",
      "3. Analyze",
      "4. Improve",
      "5. Control",
      "6. Conclusion",
      "7. Document Reviewed",
    ]);
    expect(demo[0]?.children?.map((c) => c.label)).toEqual([
      "1.1 Details Investigation",
    ]);
    expect(
      demo.find((e) => e.label === "3. Analyze")?.children?.map((c) => c.label)
    ).toEqual([
      "3.1 6 M Method",
      "3.2 5 Why Approach",
      "3.3 Brainstorming",
      "3.4 Other Tool if Any",
      "3.5 Investigation Outcome",
      "3.6 Identified Root Cause / Probable Cause",
      "3.7 Impact Assessment",
    ]);
    expect(
      demo.find((e) => e.label === "4. Improve")?.children?.map((c) => c.label)
    ).toEqual(["4.1 Corrective Action"]);
    expect(
      demo.find((e) => e.label === "5. Control")?.children?.map((c) => c.label)
    ).toEqual(["5.1 Preventive Action"]);
    expect(
      demo.find((e) => e.label === "7. Document Reviewed")?.children?.map(
        (c) => c.label
      )
    ).toEqual(["7.1 List of attachment"]);

    const mj = getReportTableOfContents("investigation_report", "mj");
    expect(mj.map((e) => e.label)).toEqual([
      "1. Define",
      "2. Measure",
      "3. Analyze",
      "4. Improve",
      "5. Control",
      "6. Document Reviewed",
    ]);
    expect(mj.map((e) => e.label)).not.toContain("6. Conclusion");
  });

  it("renumbers QRA F02 headings onto 1. / 1.1 and keeps editor section keys", () => {
    const toc = getReportTableOfContents("quality_risk_assessment", "mj");
    expect(toc.map((e) => e.label)).toEqual([
      "1. Pre-approval (Before Implementation)",
      "2. Details of the Risk Assessment",
      "3. Risk Identification and Evaluation",
      "4. Risk Communication",
      "5. Mitigation Plan and Closure",
      "6. Revision History",
      "7. Post-approval (After Implementation)",
    ]);
    const details = toc.find((e) => e.label === "2. Details of the Risk Assessment");
    expect(details?.sectionKey).toBeUndefined();
    expect(details?.children?.map((c) => c.label)).toEqual([
      "2.1 Objective",
      "2.2 Scope",
      "2.3 System / Equipment / Instrument Overview",
      "2.4 Procedure",
      "2.5 Risk Assessment Team Members",
      "2.6 Risk Identification",
      "2.7 Risk Measurement by Failure Mode Effect Analysis",
      "2.8 Risk Assessment Approach",
    ]);
    expect(details?.children?.map((c) => c.sectionKey)).toEqual([
      "qra_objective",
      "qra_scope",
      "qra_overview",
      "qra_procedure",
      "qra_team",
      "qra_risk_identification",
      "qra_fmea",
      "qra_approach",
    ]);
    expect(
      toc.find((e) => e.label === "1. Pre-approval (Before Implementation)")
        ?.sectionKey
    ).toBeUndefined();
  });

  it("renumbers ELR 1.0 / 3.1 onto 1. / 3.1 and maps recommendation onto conclusion", () => {
    const toc = getReportTableOfContents("equipment_lifecycle_report", "mj");
    expect(toc[0]).toEqual({ label: "1. Purpose", sectionKey: "elr_objective" });

    const observations = toc.find((e) => e.label === "3. Observations and Results");
    expect(observations?.sectionKey).toBeUndefined();
    expect(observations?.children?.map((c) => c.label)).toEqual([
      "3.1 Responsibility",
      "3.2 Abbreviations",
      "3.3 Equipment and System Description",
      "3.4 Qualification and Periodic Re-Qualification History",
      "3.5 Process Validation Review",
      "3.6 Cleaning Validation Review",
      "3.7 Quality Risk Assessment Review",
      "3.8 Media Fill / Aseptic Process Simulation",
      "3.9 Alarm Trends",
      "3.10 Monitoring",
      "3.11 Calibration of Associated Instruments",
      "3.12 Preventive Maintenance",
      "3.13 Breakdowns and Trends",
      "3.14 QMS Records since Last Periodic Re-Qualification",
      "3.15 Access Control",
      "3.16 Audit Trail Review",
      "3.17 Computerized System Validation Status",
    ]);
    const alarms = observations?.children?.find(
      (c) => c.label === "3.9 Alarm Trends"
    );
    expect(alarms?.sectionKey).toBe("elr_alarms");
    expect(alarms?.children?.[0]).toEqual({
      label: "3.9.1 Alarm Trend Summary",
      sectionKey: "elr_alarms",
    });
    expect(
      outlineLabelsForSection(
        "equipment_lifecycle_report",
        "elr_preventive_maintenance",
        "mj"
      )
    ).toEqual(["3.12 Preventive Maintenance"]);
    expect(
      outlineLabelsForSection("equipment_lifecycle_report", "elr_monitoring", "mj")
    ).toEqual(["3.10 Monitoring"]);
    expect(
      outlineLabelsForSection("equipment_lifecycle_report", "elr_alarms", "mj")
    ).toEqual(["3.9 Alarm Trends", "3.9.1 Alarm Trend Summary"]);
    const breakdowns = observations?.children?.find(
      (c) => c.label === "3.13 Breakdowns and Trends"
    );
    expect(breakdowns?.sectionKey).toBe("elr_breakdowns");
    expect(breakdowns?.children?.[0]).toEqual({
      label: "3.13.1 Breakdown Trend Summary",
      sectionKey: "elr_breakdowns",
    });
    const summary = toc.find((e) => e.label === "5. Summary and Conclusion");
    expect(summary?.sectionKey).toBeUndefined();
    expect(summary?.children).toEqual([
      {
        label: "5.1 System Trends and Patterns",
        sectionKey: "elr_system_trends",
      },
      {
        label: "5.2 Risk Assessment and Prioritized Actions",
        sectionKey: "elr_risk_actions",
      },
      { label: "5.3 Conclusion", sectionKey: "elr_conclusion" },
    ]);
    expect(toc.find((e) => e.label === "6. Recommendation")?.sectionKey).toBe(
      "elr_conclusion"
    );
    expect(toc.find((e) => e.label === "9. Approval Page")?.sectionKey).toBeUndefined();
  });

  it("returns a numbered body row for generic documents", () => {
    expect(getReportTableOfContents("generic_document", "demo")).toEqual([
      { label: "1. Document", sectionKey: "body" },
    ]);
  });

  it("numbers titled gallery boxes for a complete demo template", () => {
    const toc = getReportTableOfContents(
      "generic_document",
      "demo",
      undefined,
      { demoTemplateId: "capa" }
    );
    expect(toc[0]).toEqual({
      label: "1. Problem description",
      sectionKey: "capa_problem",
    });
    expect(toc.at(-1)?.sectionKey).toBe("capa_closure");
    expect(toc.some((entry) => entry.sectionKey === "body")).toBe(false);
  });

  it("numbers 3xper vendor qualification Cover through scoring", () => {
    const toc = getReportTableOfContents("vendor_qualification", "3xper");
    expect(toc[0]).toEqual({ label: "1. Cover", sectionKey: "vq_cover" });
    expect(toc.at(-1)?.sectionKey).toBe("vq_scoring");
    expect(toc).toHaveLength(16);
  });

  it("numbers the 3xper qualification summary report like the form Index", () => {
    const toc = getReportTableOfContents("qualification_summary_report", "3xper");
    expect(toc.map((entry) => entry.label)).toEqual([
      "1. Introduction",
      "2. Overview and Background",
      "3. Qualification Lifecycle",
      "4. Standard Operation Procedures",
      "5. Requirement Traceability Matrix",
      "6. Qualified Operating Parameter Details",
      "7. Conclusion",
    ]);
    expect(toc[0].children?.[0]).toEqual({
      label: "1.1 Objective",
      sectionKey: "qsr_objective",
    });
    expect(toc[4].children?.map((entry) => entry.sectionKey)).toEqual([
      "qsr_rtm_process",
      "qsr_rtm_control",
      "qsr_rtm_gmp",
      "qsr_rtm_safety",
      "qsr_rtm_csv",
      "qsr_rtm_maintenance",
    ]);
  });

  it("lists the 3xper cleaning validation protocol 1.0–25.0 outline", () => {
    const toc = getReportTableOfContents("cleaning_verification_protocol", "3xper");
    expect(toc[0]).toEqual({
      label: "1.0 Approval Signatures",
      sectionKey: "cvp_approvals",
    });
    expect(toc.at(-1)?.sectionKey).toBe("cvp_history");
    expect(toc.at(-1)?.label).toBe("25.0 History of the Document");
    expect(toc.find((e) => e.sectionKey === "cvp_methodology")?.label).toBe(
      "12.0 Cleaning Validation Methodology"
    );
    expect(toc.find((e) => e.sectionKey === "cvp_overall_results")?.label).toBe(
      "21.0 Overall Cleaning Results Summary & Conclusion"
    );
    expect(toc.find((e) => e.sectionKey === "cvp_recommendations")?.label).toBe(
      "Recommendations"
    );
    const sampling = toc.find((e) => e.sectionKey === "cvp_sampling_plan");
    expect(sampling?.label).toMatch(/^15\.0 /);
    expect(sampling?.children?.map((e) => e.label)).toEqual([
      "15.1 Nitrosamine Limits in the Rinse Samples",
      "15.2 Process Line Cleaning Verification Summary",
      "15.3 Manufacturing Area Cleaning Verification",
    ]);
    expect(sampling?.children?.map((e) => e.sectionKey)).toEqual([
      "cvp_nitrosamine",
      "cvp_process_line",
      "cvp_manufacturing_area",
    ]);
  });

  it("replaces the 15.1 seed Contents row with live equipment H2 titles", () => {
    const toc = getReportTableOfContents(
      "cleaning_verification_protocol",
      "3xper",
      {
        cvp_equipment_sampling: {
          items: [
            {
              type: "doc",
              content: [
                {
                  type: "heading",
                  attrs: { level: 2 },
                  content: [
                    {
                      type: "text",
                      text: "15.1 Glass Lined Reactor (GLR-1302)",
                    },
                  ],
                },
              ],
            },
            {
              type: "doc",
              content: [
                {
                  type: "heading",
                  attrs: { level: 2 },
                  content: [
                    { type: "text", text: "15.2 Nutsche Filter (NF-1304)" },
                  ],
                },
              ],
            },
          ],
        },
      }
    );
    const sampling = toc.find((e) => e.sectionKey === "cvp_sampling_plan");
    expect(sampling?.children?.slice(0, 2).map((e) => e.label)).toEqual([
      "15.1 Glass Lined Reactor (GLR-1302)",
      "15.2 Nutsche Filter (NF-1304)",
    ]);
    expect(sampling?.children?.slice(0, 2).map((e) => e.jumpId)).toEqual([
      "cvp_equipment_sampling-item-0",
      "cvp_equipment_sampling-item-1",
    ]);
    expect(sampling?.children?.[2]?.sectionKey).toBe("cvp_nitrosamine");
  });
});

describe("numberTableOfContents", () => {
  it("does not treat 6 M Method as an outline number", () => {
    expect(stripOutlinePrefix("6 M Method")).toBe("6 M Method");
    expect(
      numberTableOfContents([
        {
          label: "Analyze",
          children: [{ label: "6 M Method", sectionKey: "analyze" }],
        },
      ])[0]?.children?.[0]?.label
    ).toBe("1.1 6 M Method");
  });
});

describe("flattenTableOfContents", () => {
  it("walks parents before nested children", () => {
    const toc = getConvergentTableOfContents("mechanical_design_verification");
    const flat = flattenTableOfContents(toc!);
    const methodsIdx = flat.findIndex(
      (e) => e.label === "2. Methods of Measurement"
    );
    const executedIdx = flat.findIndex(
      (e) => e.sectionKey === "executed_protocol"
    );
    expect(methodsIdx).toBeGreaterThanOrEqual(0);
    expect(executedIdx).toBeGreaterThan(methodsIdx);
  });

  it("puts software Test Equipment under Methods of Measurement", () => {
    const flat = flattenTableOfContents(
      getConvergentTableOfContents("design_verification")!
    );
    const methodsIdx = flat.findIndex(
      (e) => e.label === "Methods of Measurement"
    );
    const equipmentIdx = flat.findIndex((e) => e.label === "Test Equipment");
    expect(methodsIdx).toBeGreaterThanOrEqual(0);
    expect(equipmentIdx).toBeGreaterThan(methodsIdx);
    expect(flat[equipmentIdx]?.sectionKey).toBe("test_equipment");
  });
});
