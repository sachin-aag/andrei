import { describe, expect, it } from "vitest";
import { requiredSlots } from "@/lib/dossier/catalogue/slots";
import { MOCK_DOSSIER_SLOT_LABELS as LABELS } from "@/lib/dossier/eval/mock-dossier";
import {
  labelsForScenario,
  scoreOnboarding,
  type OnboardingPrediction,
  type OnboardingScenario,
} from "@/lib/dossier/eval/score-onboarding";

const required = requiredSlots({ deviceClass: "C", flags: [] }).map((s) => s.key);

function perfect(scenario: OnboardingScenario): OnboardingPrediction[] {
  return labelsForScenario(LABELS, scenario).map((g) => ({
    file: g.file,
    docNumber: g.docNumber,
    revision: g.revision,
    issueDate: g.issueDate,
    slots: [...g.slots],
    autoAccepted: true,
    current: g.current,
  }));
}

describe("scoreOnboarding", () => {
  it("labels 13 v1 files and 17 with v2", () => {
    expect(labelsForScenario(LABELS, "v1")).toHaveLength(13);
    expect(labelsForScenario(LABELS, "v1+v2")).toHaveLength(17);
  });

  it("lists the expected missing slots as required-but-absent for class C", () => {
    const present = new Set(labelsForScenario(LABELS, "v1").flatMap((g) => g.slots));
    const missing = required.filter((slot) => !present.has(slot));
    expect(new Set(missing)).toEqual(new Set(LABELS.expectedMissingSlotsV1));
  });

  it.each<OnboardingScenario>(["v1", "v1+v2"])("scores perfect %s predictions as ideal", (scenario) => {
    const score = scoreOnboarding(LABELS, perfect(scenario), scenario, required);
    expect(score).toMatchObject({
      autoAcceptPrecision: 1,
      autoAcceptRate: 1,
      slotMacroF1: 1,
      falseMissingRate: 0,
      falsePresentRate: 0,
      metadata: { docNumber: 1, revision: 1, issueDate: 1 },
      currentRevisionAccuracy: 1,
      missingPredictions: [],
    });
  });

  it("counts a dropped core slot as false-missing and a wrong current pick", () => {
    const predictions = perfect("v1+v2").map((p) =>
      p.file.startsWith("v1/07_") ? { ...p, slots: [], current: true } : p
    );
    const withoutV2Ifu = predictions.filter((p) => !p.file.startsWith("v2/07_"));
    const score = scoreOnboarding(LABELS, withoutV2Ifu, "v1+v2", required);
    expect(score.falseMissingRate).toBeGreaterThan(0);
    expect(score.currentRevisionAccuracy).toBeLessThan(1);
    expect(score.missingPredictions).toEqual(["v2/07_ND-LB-201_Instructions_for_use_v2.docx"]);
  });
});
