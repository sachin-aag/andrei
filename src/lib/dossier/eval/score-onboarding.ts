/**
 * Module 2 onboarding metrics: slot classification and doc-control
 * extraction scored against `slot-labels.json`.
 */

export type SlotLabelFile = {
  file: string;
  docNumber: string;
  title: string;
  revision: string;
  issueDate: string | null;
  slots: string[];
  currentWithV2: boolean;
};

export type SlotLabels = {
  description: string;
  scope: { deviceClass: string; flags: string[] };
  files: SlotLabelFile[];
  expectedMissingSlotsV1: string[];
  expectedQueueConflicts: { docNumber: string; kind: string; detail: string }[];
};

export type OnboardingPrediction = {
  file: string;
  docNumber: string | null;
  revision: string | null;
  issueDate: string | null;
  slots: string[];
  /** Above the auto-accept threshold (skipped the queue). */
  autoAccepted: boolean;
  /** Picked as the current version of its logical document. */
  current: boolean;
};

export type OnboardingScenario = "v1" | "v1+v2";

export type OnboardingScore = {
  files: number;
  autoAcceptPrecision: number | null;
  autoAcceptRate: number;
  slotMacroF1: number;
  falseMissingRate: number | null;
  falsePresentRate: number | null;
  metadata: { docNumber: number; revision: number; issueDate: number };
  currentRevisionAccuracy: number | null;
  missingPredictions: string[];
};

const ratio = (num: number, den: number) => (den === 0 ? null : num / den);

export function labelsForScenario(
  labels: SlotLabels,
  scenario: OnboardingScenario
): (SlotLabelFile & { current: boolean })[] {
  return labels.files
    .filter((file) => scenario === "v1+v2" || file.file.startsWith("v1/"))
    .map((file) => ({
      ...file,
      current: scenario === "v1" ? true : file.currentWithV2,
    }));
}

export function scoreOnboarding(
  labels: SlotLabels,
  predictions: readonly OnboardingPrediction[],
  scenario: OnboardingScenario,
  /** Required slot keys for the scope (from `requiredSlots`). */
  requiredSlotKeys: readonly string[]
): OnboardingScore {
  const gold = labelsForScenario(labels, scenario);
  const byFile = new Map(predictions.map((p) => [p.file, p]));
  const missingPredictions = gold.filter((g) => !byFile.has(g.file)).map((g) => g.file);

  let autoAssignments = 0;
  let autoCorrect = 0;
  let autoFiles = 0;
  const meta = { docNumber: 0, revision: 0, issueDate: 0 };
  for (const g of gold) {
    const p = byFile.get(g.file);
    if (!p) continue;
    if (p.autoAccepted) {
      autoFiles += 1;
      for (const slot of p.slots) {
        autoAssignments += 1;
        if (g.slots.includes(slot)) autoCorrect += 1;
      }
    }
    if (p.docNumber === g.docNumber) meta.docNumber += 1;
    if ((p.revision ?? "") === g.revision) meta.revision += 1;
    if ((p.issueDate ?? null) === g.issueDate) meta.issueDate += 1;
  }

  // Macro-F1 over slots that appear in gold or predictions.
  const slotKeys = new Set<string>();
  for (const g of gold) g.slots.forEach((s) => slotKeys.add(s));
  for (const p of predictions) p.slots.forEach((s) => slotKeys.add(s));
  const f1s = [...slotKeys].map((slot) => {
    let tp = 0;
    let fp = 0;
    let fn = 0;
    for (const g of gold) {
      const predicted = byFile.get(g.file)?.slots.includes(slot) ?? false;
      const actual = g.slots.includes(slot);
      if (predicted && actual) tp += 1;
      else if (predicted) fp += 1;
      else if (actual) fn += 1;
    }
    return tp === 0 ? 0 : (2 * tp) / (2 * tp + fp + fn);
  });

  const goldPresent = new Set(gold.flatMap((g) => g.slots));
  const predictedPresent = new Set(
    gold.flatMap((g) => byFile.get(g.file)?.slots ?? [])
  );
  const requiredPresent = requiredSlotKeys.filter((s) => goldPresent.has(s));
  const requiredAbsent = requiredSlotKeys.filter((s) => !goldPresent.has(s));

  // Current-version pick per logical document.
  const groups = new Map<string, typeof gold>();
  for (const g of gold) groups.set(g.docNumber, [...(groups.get(g.docNumber) ?? []), g]);
  let currentCorrect = 0;
  for (const files of groups.values()) {
    const goldCurrent = files.find((f) => f.current)?.file;
    const predictedCurrent = files.filter((f) => byFile.get(f.file)?.current).map((f) => f.file);
    if (predictedCurrent.length === 1 && predictedCurrent[0] === goldCurrent) currentCorrect += 1;
  }

  return {
    files: gold.length,
    autoAcceptPrecision: ratio(autoCorrect, autoAssignments),
    autoAcceptRate: gold.length === 0 ? 0 : autoFiles / gold.length,
    slotMacroF1: f1s.length === 0 ? 0 : f1s.reduce((a, b) => a + b, 0) / f1s.length,
    falseMissingRate: ratio(
      requiredPresent.filter((s) => !predictedPresent.has(s)).length,
      requiredPresent.length
    ),
    falsePresentRate: ratio(
      requiredAbsent.filter((s) => predictedPresent.has(s)).length,
      requiredAbsent.length
    ),
    metadata: {
      docNumber: gold.length ? meta.docNumber / gold.length : 0,
      revision: gold.length ? meta.revision / gold.length : 0,
      issueDate: gold.length ? meta.issueDate / gold.length : 0,
    },
    currentRevisionAccuracy: ratio(currentCorrect, groups.size),
    missingPredictions,
  };
}

/** Module 2 targets (hypotheses). */
export const ONBOARDING_TARGETS = {
  autoAcceptPrecision: 0.97,
  autoAcceptRate: 0.7,
  slotMacroF1: 0.9,
  falseMissingRate: 0.02,
  falsePresentRate: 0.03,
  metadata: { docNumber: 0.95, revision: 0.95, issueDate: 0.9 },
  currentRevisionAccuracy: 0.98,
} as const;
