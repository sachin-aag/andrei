import type { LlmRunner } from "@/lib/dossier/engine/types";
import { runChecksOnOnboarding } from "@/lib/dossier/eval/live-checks";
import { onboardingPredictions, runOnboardingOnFiles } from "@/lib/dossier/eval/live-onboarding";
import { renderMockDocx, type MockSpec } from "@/lib/dossier/eval/mock-spec";

/** A generated mock through onboarding and every check, from the spec alone (no files on disk). */
export async function runSpecOnboarding(spec: MockSpec) {
  const onboarding = await runOnboardingOnFiles(
    spec.documents.map((doc, index) => ({
      file: doc.file,
      buffer: renderMockDocx(doc),
      uploadedAt: new Date(Date.UTC(2026, 11, 1, 0, 0, index)).toISOString(),
    })),
    { basicUdiDis: spec.scope.basicUdiDis, tradeName: spec.scope.tradeName ?? "", product: spec.scope.product },
    spec.name
  );
  return { ...onboarding, predictions: onboardingPredictions(onboarding.result) };
}

export async function runSpecChecks(spec: MockSpec, llm: LlmRunner | null = null, scope = spec.scope) {
  return runChecksOnOnboarding(await runSpecOnboarding(spec), llm, scope);
}
