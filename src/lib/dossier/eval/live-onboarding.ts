import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isAutoAccepted, runOnboardingPipeline, type PipelineResult, type PipelineScope } from "@/lib/dossier/classify/pipeline";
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

export type OnboardingInputFile = { file: string; buffer: Buffer; uploadedAt: string };

/** Onboarding on any file set: the pipeline exactly as an upload runs it, without DB or storage. */
export async function runOnboardingOnFiles(
  inputs: readonly OnboardingInputFile[],
  scope: PipelineScope,
  folder = "mock-dossier"
): Promise<{ result: PipelineResult; files: LiveOnboardingFile[] }> {
  const files = await Promise.all(
    inputs.map(async (entry) => ({
      id: entry.file,
      filename: path.basename(entry.file),
      relativePath: `${folder}/${entry.file}`,
      sha256: createHash("sha256").update(entry.buffer).digest("hex"),
      uploadedAt: entry.uploadedAt,
      text: await docxVersionText(entry.buffer),
    }))
  );
  return { result: runOnboardingPipeline({ files, scope, learnedPatterns: [] }), files };
}

export function onboardingPredictions(result: PipelineResult): OnboardingPrediction[] {
  const currentIds = new Set(result.documents.map((doc) => doc.currentVersionId));
  return result.files.map((file) => ({
    file: file.id,
    docNumber: file.docControl.docNumber,
    revision: file.docControl.revision,
    issueDate: file.docControl.issueDate,
    slots: file.suggestions.map((s) => s.slot),
    autoAccepted: isAutoAccepted(file, result.conflicts),
    current: currentIds.has(file.id),
  }));
}

export async function runLiveOnboarding(scenario: OnboardingScenario): Promise<{
  predictions: OnboardingPrediction[];
  result: PipelineResult;
  files: LiveOnboardingFile[];
}> {
  const gold = labelsForScenario(MOCK_DOSSIER_SLOT_LABELS, scenario);
  const { result, files } = await runOnboardingOnFiles(
    gold.map((entry, index) => ({
      file: entry.file,
      buffer: fs.readFileSync(path.join(MOCK_DOSSIER_DIR, entry.file)),
      // v2 files are uploaded after v1, as a customer would.
      uploadedAt: new Date(Date.UTC(2026, 11, entry.file.startsWith("v2/") ? 2 : 1, 0, 0, index)).toISOString(),
    })),
    { basicUdiDis: ["TEST-BUDI-NDX-CTNG-01"], tradeName: "NeckarAmp CT/NG Real-Time PCR Kit" }
  );
  return { predictions: onboardingPredictions(result), result, files };
}
