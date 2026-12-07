import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findingFingerprint } from "@/lib/dossier/engine/fingerprint";
import type { EngineResult } from "@/lib/dossier/engine/run";
import { runLiveChecks } from "@/lib/dossier/eval/live-checks";
import { replayLlmRunner } from "@/lib/dossier/eval/llm-replay";
import { MOCK_DOSSIER_DIR } from "@/lib/dossier/eval/mock-dossier";
import type { OnboardingScenario } from "@/lib/dossier/eval/score-onboarding";

/**
 * Golden findings for the IVD mock dossier (plan 2, P5). Refactors that are
 * meant to change nothing (frameworks, catalogues, scope shape) must leave
 * these files byte-identical. Regenerate only on purpose:
 * DOSSIER_GOLDEN_UPDATE=1 pnpm exec vitest run src/lib/dossier/engine/golden.test.ts
 */

function serialize(engine: EngineResult) {
  return {
    runs: engine.runs,
    findings: engine.findings
      .map((f) => ({
        fingerprint: findingFingerprint(f),
        checkId: f.checkId,
        kind: f.kind,
        severity: f.severity,
        method: f.method,
        needsExpert: f.needsExpert,
        fieldType: f.fieldType,
        subjectKey: f.subjectKey,
        title: f.title,
        message: f.message,
        referenceValue: f.referenceValue,
        catalogueRefs: f.catalogueRefs,
        citations: f.citations.map((c) => ({ docNumber: c.docNumber, filename: c.filename, role: c.role, section: c.section, value: c.value ?? null, quote: c.quote })),
      }))
      .sort((a, b) => a.fingerprint.localeCompare(b.fingerprint)),
  };
}

const golden = (scenario: OnboardingScenario) => path.join(MOCK_DOSSIER_DIR, `golden-${scenario === "v1" ? "v1" : "v1-v2"}.json`);

describe("golden findings on the IVD mock dossier (replayed LLM)", () => {
  for (const scenario of ["v1", "v1+v2"] as const) {
    it(`${scenario}: findings are unchanged`, async () => {
      const { engine } = await runLiveChecks(scenario, replayLlmRunner());
      const actual = `${JSON.stringify(serialize(engine), null, 2)}\n`;
      if (process.env.DOSSIER_GOLDEN_UPDATE === "1") fs.writeFileSync(golden(scenario), actual);
      expect(actual).toBe(fs.readFileSync(golden(scenario), "utf8"));
    });
  }
});
