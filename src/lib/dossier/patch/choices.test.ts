import { describe, expect, it } from "vitest";
import type { Citation } from "@/lib/dossier/engine/types";
import { defaultChoice, findingForTarget, fixChoices } from "@/lib/dossier/patch/choices";
import type { PatchFinding } from "@/lib/dossier/patch/draft";

const cite = (docNumber: string, role: Citation["role"], value?: string, quote = `${docNumber} text`): Citation => ({
  versionId: `v-${docNumber}`,
  docNumber,
  filename: `${docNumber}.docx`,
  section: null,
  quote,
  role,
  ...(value ? { value } : {}),
});

const finding = (overrides: Partial<PatchFinding>): PatchFinding => ({
  checkId: "LBL",
  kind: "inconsistent",
  fieldType: "storage_temperature",
  subjectKey: "ND-LB-203",
  title: "t",
  message: "m",
  referenceValue: "2–30 °C",
  citations: [],
  ...overrides,
});

describe("fixChoices", () => {
  const storage = finding({
    citations: [cite("ND-LB-203", "deviation", "2-8 °C"), cite("ND-LB-201", "reference", "2–30 °C"), cite("ND-LB-204", "reference", "2–30 °C")],
  });

  it("offers one choice per value of an inconsistency, the check's side first", () => {
    const choices = fixChoices(storage);
    expect(choices.map((c) => c.label)).toEqual(["2–30 °C is correct", "2-8 °C is correct"]);
    expect(defaultChoice(choices)).toBe(choices[0]);
    expect(choices[0]!.targets.map((t) => t.label)).toEqual(["ND-LB-203"]);
    expect(choices[0]!.sources).toEqual(["ND-LB-201", "ND-LB-204"]);
  });

  it("picking the flagged document's value changes every document that disagrees with it", () => {
    const flipped = fixChoices(storage)[1]!;
    expect(flipped.action).toBe("edit");
    expect(flipped.engineDefault).toBe(false);
    expect(flipped.targets.map((t) => t.label)).toEqual(["ND-LB-201", "ND-LB-204"]);
    expect(flipped.detail).toBe("Andrei changes ND-LB-201 and ND-LB-204 to agree with ND-LB-203.");

    const forTarget = findingForTarget(storage, flipped, flipped.targets[0]!);
    expect(forTarget.referenceValue).toBe("2-8 °C");
    expect(forTarget.citations.map((c) => [c.docNumber, c.role])).toEqual([
      ["ND-LB-201", "deviation"],
      ["ND-LB-203", "reference"],
    ]);
    expect(forTarget.reviewerChoice).toContain("change ND-LB-201 to agree with ND-LB-203");
  });

  it("leaves the check's own direction untouched, so cached drafts still apply", () => {
    const engine = fixChoices(storage)[0]!;
    expect(findingForTarget(storage, engine, engine.targets[0]!)).toBe(storage);
  });

  it("treats a value that only the scope holds as a side; taking the document's value is a recorded decision", () => {
    const udi = finding({ checkId: "C-01", fieldType: "basic_udi_di", referenceValue: "0123ABC", citations: [cite("ND-LB-201", "deviation", "0999XYZ")] });
    const [scope, document] = fixChoices(udi);
    expect(scope!.engineDefault).toBe(true);
    expect(scope!.sources).toEqual(["the scope"]);
    expect(scope!.targets.map((t) => t.label)).toEqual(["ND-LB-201"]);
    expect(document!.action).toBe("record");
    expect(document!.detail).toContain("Scope tab");
  });

  it("groups by role when the passages carry no values", () => {
    const choices = fixChoices(
      finding({ referenceValue: "clinician-collected swab", citations: [cite("ND-SSP-801", "deviation"), cite("ND-LB-201", "reference"), cite("ND-DD-101", "context")] })
    );
    expect(choices.map((c) => c.key)).toEqual(["role:reference", "role:deviation"]);
    expect(choices[1]!.targets.map((t) => t.label)).toEqual(["ND-LB-201"]);
  });

  it("lets the reviewer keep an unsupported claim instead of removing it", () => {
    const choices = fixChoices(
      finding({ checkId: "C-06", kind: "unsupported_claim", referenceValue: null, citations: [cite("ND-LB-201", "deviation", "rectal swab"), cite("ND-AP-401", "context")] })
    );
    expect(choices.map((c) => [c.key, c.action, c.engineDefault])).toEqual([
      ["remove_claim", "edit", true],
      ["keep_claim", "record", false],
    ]);
    expect(choices[0]!.label).toBe("Remove the claim from ND-LB-201");
  });

  it("for a file's revision against the index, never edits the file's own revision", () => {
    const choices = fixChoices(
      finding({
        checkId: "C-14",
        kind: "outdated_reference",
        fieldType: "file_revision",
        referenceValue: "rev C",
        citations: [cite("ND-RM-501", "deviation", "rev B"), cite("ND-TD-000", "reference", "rev C")],
      })
    );
    expect(choices.map((c) => [c.key, c.action, c.engineDefault])).toEqual([
      ["index_right", "record", true],
      ["file_right", "edit", false],
    ]);
    expect(choices[1]!.targets.map((t) => t.label)).toEqual(["ND-TD-000"]);
    const forIndex = findingForTarget(finding({ kind: "outdated_reference", citations: [cite("ND-RM-501", "deviation", "rev B"), cite("ND-TD-000", "reference", "rev C")] }), choices[1]!, choices[1]!.targets[0]!);
    expect(forIndex.citations.map((c) => [c.docNumber, c.role])).toEqual([
      ["ND-TD-000", "deviation"],
      ["ND-RM-501", "reference"],
    ]);
  });

  it("for a cited revision, offers updating the citation or keeping it on purpose", () => {
    const choices = fixChoices(
      finding({
        checkId: "C-14",
        kind: "outdated_reference",
        fieldType: "cited_revision",
        referenceValue: "ND-AP-401 rev D",
        citations: [cite("ND-GS-001", "deviation"), cite("ND-TD-000", "reference", "rev D")],
      })
    );
    expect(choices.map((c) => [c.key, c.action])).toEqual([
      ["update_citation", "edit"],
      ["keep_citation", "record"],
    ]);
    expect(choices[0]!.targets.map((t) => t.label)).toEqual(["ND-GS-001"]);
  });

  it("gives other kinds the single fix the check implies", () => {
    const choices = fixChoices(finding({ kind: "incomplete", referenceValue: null, citations: [cite("ND-PM-901", "deviation")] }));
    expect(choices).toHaveLength(1);
    expect(choices[0]!.engineDefault).toBe(true);
  });
});
