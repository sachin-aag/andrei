import { describe, expect, it } from "vitest";
import { MDR_MOCK_SPEC } from "@/lib/dossier/__fixtures__/mock-mdr/spec";
import { outcomeClaims } from "@/lib/dossier/engine/checks/mdr";
import type { CheckDocument } from "@/lib/dossier/engine/types";
import type { MockBlock, MockDocument, MockSpec } from "@/lib/dossier/eval/mock-spec";
import { runSpecChecks } from "@/lib/dossier/eval/spec-checks";

const doc = (body: string): CheckDocument => ({
  versionId: "v",
  docNumber: "X-1",
  title: "X",
  filename: "x.docx",
  revision: null,
  issueDate: null,
  slots: ["sscp"],
  text: { body, headers: "", firstPage: body, source: "docx" },
});

const variant = (patch: (spec: MockSpec) => MockSpec): MockSpec => patch(structuredClone(MDR_MOCK_SPEC));
const withDoc = (spec: MockSpec, extra: MockDocument): MockSpec => ({ ...spec, documents: [...spec.documents, extra] });
const editDoc = (spec: MockSpec, docNumber: string, blocks: (b: MockBlock[]) => MockBlock[]): MockSpec => ({
  ...spec,
  documents: spec.documents.map((d) => (d.docNumber === docNumber ? { ...d, blocks: blocks(d.blocks) } : d)),
});
const titles = async (spec: MockSpec, checkId: string) => (await runSpecChecks(spec)).engine.findings.filter((f) => f.checkId === checkId).map((f) => f.title);

describe("MDR check parsers", () => {
  it("reads outcome rates from prose and table rows, with or without a space before %", () => {
    const claims = outcomeClaims(doc(["Fusion rate at 24 months: 94.2 %.", "Outcome", "Result", "Revision rate", "2.1%", "Patients enrolled: 212"].join("\n")));
    expect(claims.map((c) => [c.outcome, c.percent])).toEqual([
      ["fusion", 94.2],
      ["revision", 2.1],
    ]);
  });

  it("reads outcome words outside spine and ortho, one key per spelling", () => {
    const claims = outcomeClaims(doc(["Hemostasis rate: 97.5 %.", "Thermal injury rate 1.2 %", "Rate of haemostasis at 30 s", "96 %"].join("\n")));
    expect(claims.map((c) => [c.outcome, c.percent])).toEqual([
      ["haemostasis", 97.5],
      ["thermal injury", 1.2],
      ["haemostasis", 96],
    ]);
  });
});

describe("MDR checks on variants of the MDR mock", () => {
  it("M-03: PMCF declared not needed with no plan and no justification", async () => {
    const spec = variant((s) =>
      editDoc({ ...s, documents: s.documents.filter((d) => d.docNumber !== "ND-MD-802") }, "ND-MD-801", (b) => [...b, { heading: "3 PMCF" }, { p: "PMCF is not required." }])
    );
    expect(await titles(spec, "M-03")).toEqual(["ND-MD-801 says PMCF is not needed, with no justification and no PMCF plan"]);
    const justified = variant((s) =>
      editDoc({ ...s, documents: s.documents.filter((d) => d.docNumber !== "ND-MD-802") }, "ND-MD-801", (b) => [...b, { heading: "3 PMCF" }, { p: "PMCF is not required because the clinical data are sufficient for the lifetime claimed." }])
    );
    expect(await titles(justified, "M-03")).toEqual([]);
  });

  it("M-05: CMR / ED above 0.1 % w/w needs a justification and a label statement", async () => {
    const spec = variant((s) => ({ ...s, scope: { ...s.scope, flags: [...s.scope.flags, "cmr_ed"] } }));
    expect(await titles(spec, "M-05")).toEqual(
      expect.arrayContaining(["CMR / endocrine-disrupting substances above 0.1 % w/w without a justification in the biological evaluation", "CMR / endocrine-disrupting substances above 0.1 % w/w without a statement on the label"])
    );
  });

  it("M-07: a lifetime stated differently in one document", async () => {
    const spec = variant((s) => editDoc(s, "ND-MD-501", (b) => b.map((x) => ("p" in x && /Lifetime of the patient/.test(x.p) ? { p: "Expected lifetime: 10 years." } : x))));
    expect(await titles(spec, "M-07")).toContain("ND-MD-501 gives the expected lifetime as 10 years; ND-MD-201 says lifetime of the patient");
  });

  it("M-08: the software version on the label differs from the software documentation", async () => {
    const spec = variant((s) =>
      withDoc(
        editDoc({ ...s, scope: { ...s.scope, flags: [...s.scope.flags, "software"] } }, "ND-MD-201", (b) => [...b, { heading: "16 Planning software" }, { p: "Use with VertaPlan software version 2.4.0." }]),
        { file: "v1/30_ND-MD-605_Software_lifecycle_documentation.docx", docNumber: "ND-MD-605", title: "Software lifecycle documentation (IEC 62304)", revision: "1", issueDate: "2026-08-01", slots: ["software_lifecycle"], blocks: [{ heading: "1 Release" }, { p: "VertaPlan software version 2.3.1, safety class B." }] }
      )
    );
    expect(await titles(spec, "M-08")).toEqual(["ND-MD-201 names software version 2.4.0; the software documentation is for 2.3.1"]);
  });

  it("M-10: the IFU claims a tighter accuracy than the metrology evidence shows", async () => {
    const spec = variant((s) =>
      withDoc(
        editDoc({ ...s, scope: { ...s.scope, flags: [...s.scope.flags, "measuring"] } }, "ND-MD-201", (b) => [...b, { heading: "16 Measuring function" }, { p: "Height gauge accuracy: ±0.1 mm." }]),
        { file: "v1/31_ND-MD-606_Measuring_accuracy_report.docx", docNumber: "ND-MD-606", title: "Measuring function accuracy report", revision: "1", issueDate: "2026-08-01", slots: ["measuring_accuracy"], blocks: [{ heading: "1 Result" }, { p: "Demonstrated accuracy: ±0.2 mm over the range." }] }
      )
    );
    expect(await titles(spec, "M-10")).toEqual(["The IFU claims accuracy ±0.1 mm; the metrology evidence shows ±0.2 mm"]);
  });

  it("M-10: an accuracy claim in a table row (cells read as separate lines)", async () => {
    const spec = variant((s) =>
      withDoc(
        editDoc({ ...s, scope: { ...s.scope, flags: [...s.scope.flags, "measuring"] } }, "ND-MD-201", (b) => [...b, { heading: "16 Technical data" }, { table: [["Parameter", "Value"], ["Output power accuracy", "±10 %"]] }]),
        { file: "v1/31_ND-MD-606_Measuring_accuracy_report.docx", docNumber: "ND-MD-606", title: "Measuring function accuracy report", revision: "1", issueDate: "2026-08-01", slots: ["measuring_accuracy"], blocks: [{ heading: "1 Result" }, { table: [["Setting", "Maximum deviation"], ["40 W cut", "±14.6 %"]] }] }
      )
    );
    expect(await titles(spec, "M-10")).toEqual(["The IFU claims accuracy ±10 %; the metrology evidence shows ±14.6 %"]);
  });

  it("M-06: parts sterilised by different validated methods are not flagged", async () => {
    const steam = "Reusable forceps: steam sterilise at 134 °C for 3 minutes before each use.";
    const spec = variant((s) =>
      withDoc(
        editDoc(s, "ND-MD-201", (b) => [...b, { heading: "16 Reprocessing" }, { p: steam }]),
        { file: "v1/32_ND-MD-607_Steam_sterilisation_validation.docx", docNumber: "ND-MD-607", title: "Steam sterilisation validation (reusable instruments)", revision: "1", issueDate: "2026-08-01", slots: ["sterilisation_validation"], blocks: [{ heading: "1 Method" }, { p: "Moist heat (steam) sterilisation per ISO 17665-1, 134 °C, 3 min; SAL 10⁻⁶." }] }
      )
    );
    const found = await titles(spec, "M-06");
    expect(found.filter((t) => t.startsWith("ND-MD-201"))).toEqual([]);
    // The planted EO label is still caught: EO is validated nowhere.
    expect(found.some((t) => /ethylene oxide/.test(t))).toBe(true);
  });

  it("MDR checks do not run on an IVD dossier", async () => {
    const { US_MOCK_SPEC } = await import("@/lib/dossier/__fixtures__/mock-us/spec");
    const { engine } = await runSpecChecks(US_MOCK_SPEC);
    expect(engine.runs.some((r) => r.checkId.startsWith("M-"))).toBe(false);
  });
});
