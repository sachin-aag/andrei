import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isAutoAccepted, runOnboardingPipeline, type PipelineResult } from "@/lib/dossier/classify/pipeline";
import { docxVersionText, type VersionText } from "@/lib/dossier/docx-text";
import { MOCK_DOSSIER_DIR, MOCK_DOSSIER_SLOT_LABELS } from "@/lib/dossier/eval/mock-dossier";
import {
  labelsForScenario,
  type OnboardingPrediction,
  type OnboardingScenario,
} from "@/lib/dossier/eval/score-onboarding";

/** Runs the onboarding pipeline on the mock dossier fixtures (no DB, no storage). */
export type LiveOnboardingFile = {
  id: string;
  filename: string;
  relativePath: string;
  sha256: string;
  uploadedAt: string;
  text: VersionText;
};

export async function runLiveOnboarding(scenario: OnboardingScenario): Promise<{
  predictions: OnboardingPrediction[];
  result: PipelineResult;
  files: LiveOnboardingFile[];
}> {
  const gold = labelsForScenario(MOCK_DOSSIER_SLOT_LABELS, scenario);
  const files = await Promise.all(
    gold.map(async (entry, index) => {
      const buffer = fs.readFileSync(path.join(MOCK_DOSSIER_DIR, entry.file));
      return {
        id: entry.file,
        filename: path.basename(entry.file),
        relativePath: `mock-dossier/${entry.file}`,
        sha256: createHash("sha256").update(buffer).digest("hex"),
        // v2 files are uploaded after v1, as a customer would.
        uploadedAt: new Date(Date.UTC(2026, 11, entry.file.startsWith("v2/") ? 2 : 1, 0, 0, index)).toISOString(),
        text: await docxVersionText(buffer),
      };
    })
  );
  const result = runOnboardingPipeline({
    files,
    scope: { basicUdiDis: ["TEST-BUDI-NDX-CTNG-01"], tradeName: "NeckarAmp CT/NG Real-Time PCR Kit" },
    learnedPatterns: [],
  });
  const currentIds = new Set(result.documents.map((doc) => doc.currentVersionId));
  const predictions = result.files.map((file) => ({
    file: file.id,
    docNumber: file.docControl.docNumber,
    revision: file.docControl.revision,
    issueDate: file.docControl.issueDate,
    slots: file.suggestions.map((s) => s.slot),
    autoAccepted: isAutoAccepted(file, result.conflicts),
    current: currentIds.has(file.id),
  }));
  return { predictions, result, files };
}
