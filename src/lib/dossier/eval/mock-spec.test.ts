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

describe("US mock (plan 2, P11)", () => {
  it("sorts every US document into its slots with doc control read", async () => {
    const { US_MOCK_SPEC } = await import("@/lib/dossier/__fixtures__/mock-us/spec");
    const { requiredSlots } = await import("@/lib/dossier/catalogue/slots");
    const { applicabilityScopeOf } = await import("@/lib/dossier/scope");
    const { predictions } = await runSpecOnboarding(US_MOCK_SPEC);
    const required = requiredSlots(applicabilityScopeOf(US_MOCK_SPEC.scope)).map((s) => s.key);
    const score = scoreOnboarding(slotLabelsFromSpec(US_MOCK_SPEC), predictions, "v1", required);
    expect(score.slotMacroF1).toBe(1);
    expect(score.autoAcceptPrecision).toBe(1);
    expect(score.metadata).toEqual({ docNumber: 1, revision: 1, issueDate: 1 });
    // Every required US slot is filled.
    const filled = new Set(predictions.flatMap((p) => p.slots));
    expect(required.filter((slot) => !filled.has(slot))).toEqual([]);
  });

  it("keeps held-out issues apart from planted ones", async () => {
    const { US_MOCK_SPEC } = await import("@/lib/dossier/__fixtures__/mock-us/spec");
    const ids = [...US_MOCK_SPEC.issues, ...US_MOCK_SPEC.heldOut].map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const issue of [...US_MOCK_SPEC.issues, ...US_MOCK_SPEC.heldOut]) {
      for (const doc of issue.docNumbers) expect(US_MOCK_SPEC.documents.some((d) => d.docNumber === doc), `${issue.id} → ${doc}`).toBe(true);
    }
  });
});
