import { buildCheckContext } from "@/lib/dossier/engine/context";
import { findingDocNumbers } from "@/lib/dossier/engine/fingerprint";
import { runDossierChecks, type EngineResult } from "@/lib/dossier/engine/run";
import type { CheckDocument, FindingDraft, LlmRunner } from "@/lib/dossier/engine/types";
import { runLiveOnboarding, type LiveOnboardingFile } from "@/lib/dossier/eval/live-onboarding";
import type { PipelineResult } from "@/lib/dossier/classify/pipeline";
import { MOCK_DOSSIER_SCOPE } from "@/lib/dossier/eval/mock-dossier";
import type { EvalFinding } from "@/lib/dossier/eval/score-findings";
import type { OnboardingScenario } from "@/lib/dossier/eval/score-onboarding";
import type { DossierScope } from "@/lib/dossier/scope";

/** Checks with no planted issues in the answer key (dossier-level, reported separately). */
export const UNSCORED_CHECK_IDS = new Set(["SLOT"]);

/**
 * Runs onboarding + every check on the mock dossier fixtures with the
 * confirmed scope from the answer key. Slots are the pipeline's
 * suggestions taken as confirmed (onboarding scores ≥ 0.99 on this set).
 */
export async function runLiveChecks(
  scenario: OnboardingScenario,
  llm: LlmRunner | null,
  scope: DossierScope = MOCK_DOSSIER_SCOPE,
  /** Swap document texts before the checks run (a patched re-upload in tests). */
  transform: (documents: CheckDocument[]) => CheckDocument[] = (documents) => documents
): Promise<{ engine: EngineResult; documents: CheckDocument[] }> {
  return runChecksOnOnboarding(await runLiveOnboarding(scenario), llm, scope, transform);
}

/** Every check on an onboarded file set, slots taken as the pipeline suggested them. */
export async function runChecksOnOnboarding(
  { result, files }: { result: PipelineResult; files: LiveOnboardingFile[] },
  llm: LlmRunner | null,
  scope: DossierScope,
  transform: (documents: CheckDocument[]) => CheckDocument[] = (documents) => documents
): Promise<{ engine: EngineResult; documents: CheckDocument[] }> {
  const currentIds = new Set(result.documents.map((doc) => doc.currentVersionId));
  const byId = new Map(files.map((file) => [file.id, file]));
  const titles = new Map(result.documents.map((doc) => [doc.docNumber, doc.title]));
  const documents: CheckDocument[] = transform(result.files
    .filter((file) => currentIds.has(file.id) || !file.docControl.docNumber)
    .map((file) => {
      const source = byId.get(file.id)!;
      return {
        versionId: file.id,
        docNumber: file.docControl.docNumber,
        title: (file.docControl.docNumber && titles.get(file.docControl.docNumber)) || file.docControl.title,
        filename: source.filename,
        revision: file.docControl.revision,
        issueDate: file.docControl.issueDate,
        slots: file.suggestions.map((s) => s.slot),
        text: source.text,
      };
    }));
  const otherDocNumbers = result.files
    .filter((file) => !currentIds.has(file.id))
    .map((file) => file.docControl.docNumber)
    .filter((n): n is string => Boolean(n));
  const ctx = buildCheckContext({
    scope,
    documents,
    otherDocNumbers,
    register: result.register,
    llm,
  });
  return { engine: await runDossierChecks(ctx), documents };
}

/** Finding → scorer input: cited documents plus every word a reviewer would read. */
export function toEvalFinding(finding: FindingDraft): EvalFinding {
  return {
    checkId: finding.checkId,
    docNumbers: findingDocNumbers(finding),
    text: [
      finding.title,
      finding.message,
      finding.referenceValue ?? "",
      ...finding.citations.flatMap((c) => [c.quote, c.value ?? ""]),
    ].join(" | "),
  };
}
