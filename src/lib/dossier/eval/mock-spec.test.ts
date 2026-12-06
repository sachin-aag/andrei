import { describe, expect, it } from "vitest";
import { TOY_DOSSIER_SPEC } from "@/lib/dossier/__fixtures__/toy-dossier/spec";
import { toEvalFinding } from "@/lib/dossier/eval/live-checks";
import { answerKeyFromSpec, renderMockDocx } from "@/lib/dossier/eval/mock-spec";
import { scoreFindings } from "@/lib/dossier/eval/score-findings";
import { scoreOnboarding } from "@/lib/dossier/eval/score-onboarding";
import { runSpecChecks, runSpecOnboarding } from "@/lib/dossier/eval/spec-checks";
import { slotLabelsFromSpec } from "@/lib/dossier/eval/mock-spec";

describe("mock-dossier generator", () => {
  it("renders the same bytes twice", () => {
    for (const doc of TOY_DOSSIER_SPEC.documents) expect(renderMockDocx(doc).equals(renderMockDocx(doc))).toBe(true);
  });

  it("sorts the toy dossier into its slots with doc control read", async () => {
    const { predictions } = await runSpecOnboarding(TOY_DOSSIER_SPEC);
    const labels = slotLabelsFromSpec(TOY_DOSSIER_SPEC);
    const score = scoreOnboarding(labels, predictions, "v1", []);
    expect(score.slotMacroF1).toBe(1);
    expect(score.metadata).toEqual({ docNumber: 1, revision: 1, issueDate: 1 });
  });

  it("finds both planted issues and does not hit the near miss", async () => {
    const { engine } = await runSpecChecks(TOY_DOSSIER_SPEC);
    const { key } = answerKeyFromSpec(TOY_DOSSIER_SPEC);
    const score = scoreFindings(key, engine.findings.filter((f) => f.checkId !== "SLOT").map(toEvalFinding));
    expect(score.missedIssueIds).toEqual([]);
    expect(score.nearMissHits).toEqual([]);
  });
});

describe("generated keys are committed", () => {
  it("matches the spec for every generated mock (regenerate with scripts/dossier/generate-mock.ts)", async () => {
    const fs = await import("node:fs");
    const { generatedKeys } = await import("../../../../scripts/dossier/generate-mock");
    const { MOCK_SPECS } = await import("@/lib/dossier/eval/mock-specs");
    for (const spec of Object.values(MOCK_SPECS)) {
      for (const [file, text] of Object.entries(generatedKeys(spec))) {
        expect(fs.readFileSync(`src/lib/dossier/__fixtures__/${spec.name}/${file}`, "utf8"), `${spec.name}/${file}`).toBe(text);
      }
    }
  });
});
